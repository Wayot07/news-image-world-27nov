// main.ts — THE WORLD, Friday 27 November 2026.
//
// The deliverable is entry.png (1024x1024): a one-image broadsheet of the
// day's world news. This program checks that the image is a well-formed
// PNG of the allowed size and copies it to the output directory.
//
// Node 22, standard library only. It touches no network, no randomness
// and no clock, so running it twice writes the same bytes twice.
//
// Try it locally (MAKEFUN_OUTPUT_DIR stands in for /output):
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// The first 8 bytes of every PNG, and the 12-byte IEND chunk that ends one.
const MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const IEND_TAIL = Buffer.from([
  0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
]);

const WANT = { width: 1024, height: 1024, maxBytes: 1024 * 1024 };

function die(reason) {
  process.stderr.write("main.ts: " + reason + "\n");
  process.exit(1);
}

function digest(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

// Read entry.png from beside this file, or stop with a clear message.
function load() {
  const here = dirname(fileURLToPath(import.meta.url));
  const file = join(here, "entry.png");
  if (!existsSync(file)) {
    die("entry.png not found next to main.ts (" + file + ")");
  }
  try {
    return { file, bytes: readFileSync(file) };
  } catch (err) {
    die("cannot read " + file + ": " + err.message);
  }
}

// Inspect a buffer: die on the first thing that makes it not a valid
// 1024x1024 PNG under the 1 MiB limit; otherwise return its dimensions.
function inspect(bytes) {
  if (bytes.length < MAGIC.length + 25 + IEND_TAIL.length) {
    die("file too short to be a PNG (" + bytes.length + " bytes)");
  }
  if (!bytes.subarray(0, MAGIC.length).equals(MAGIC)) {
    die("missing PNG signature");
  }
  if (bytes.readUInt32BE(8) !== 13) {
    die("IHDR chunk length is " + bytes.readUInt32BE(8) + ", expected 13");
  }
  if (bytes.subarray(12, 16).toString("latin1") !== "IHDR") {
    die("first chunk is not IHDR");
  }
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  if (width !== WANT.width || height !== WANT.height) {
    die("image is " + width + "x" + height + ", expected " +
      WANT.width + "x" + WANT.height);
  }
  if (bytes.length > WANT.maxBytes) {
    die("image is " + bytes.length + " bytes, over the 1 MiB limit");
  }
  if (!bytes.subarray(bytes.length - IEND_TAIL.length).equals(IEND_TAIL)) {
    die("missing IEND trailer at the end of the file");
  }
  walkChunks(bytes);
  return { width, height, bytes: bytes.length };
}

// Walk the chunk chain after IHDR (offset 33): every chunk is 4 bytes of
// length, 4 bytes of type, length bytes of data and 4 bytes of CRC. No
// chunk may run past the end of the file, and the chain must end on IEND.
function walkChunks(bytes) {
  let offset = 8 + 25;
  for (;;) {
    if (offset + 8 > bytes.length) {
      die("chunk header at offset " + offset + " runs past the end of the file");
    }
    const length = bytes.readUInt32BE(offset);
    const type = bytes.subarray(offset + 4, offset + 8).toString("latin1");
    const end = offset + 12 + length;
    if (end > bytes.length) {
      die("chunk " + type + " at offset " + offset + " overruns the file");
    }
    if (type === "IEND") {
      if (end !== bytes.length) {
        die("trailing bytes after the IEND chunk");
      }
      return;
    }
    offset = end;
  }
}

function main() {
  const { file: source, bytes: original } = load();
  const info = inspect(original);

  const outDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
  const dest = join(outDir, "entry.png");
  if (resolve(dest) === resolve(source)) {
    die("output path is the entry itself (" + dest + ") — refusing to overwrite it");
  }
  try {
    mkdirSync(outDir, { recursive: true });
    writeFileSync(dest, original);
  } catch (err) {
    die("cannot write " + dest + ": " + err.message);
  }

  let copy;
  try {
    copy = readFileSync(dest);
  } catch (err) {
    die("cannot read back " + dest + ": " + err.message);
  }
  if (copy.length !== original.length || digest(copy) !== digest(original)) {
    die("copy does not match the source byte for byte");
  }
  process.stdout.write(
    "wrote " + dest + " (" + info.bytes + " bytes, " +
    info.width + "x" + info.height + " PNG, sha256 " + digest(copy) + ")\n",
  );
}

main();
