import assert from "node:assert/strict";
import { test } from "node:test";
import { isImageId, sniffImageType } from "../src/lib/images.ts";

const bytes = (...values: number[]) => new Uint8Array([...values, ...new Array(16).fill(0)]);

test("image type comes from the file's first bytes", () => {
  assert.equal(sniffImageType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)), "image/png");
  assert.equal(sniffImageType(bytes(0xff, 0xd8, 0xff, 0xe0)), "image/jpeg");
  assert.equal(sniffImageType(bytes(0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50)), "image/webp");
  assert.equal(sniffImageType(bytes(0x47, 0x49, 0x46, 0x38, 0x39, 0x61)), "image/gif");
});

test("other files are refused", () => {
  assert.equal(sniffImageType(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), null);
  assert.equal(sniffImageType(new TextEncoder().encode("<html><script>alert(1)</script>")), null);
  assert.equal(sniffImageType(bytes(0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x41, 0x56, 0x45)), null, "RIFF WAVE audio");
  assert.equal(sniffImageType(new Uint8Array()), null);
});

test("image ids are UUIDs only", () => {
  assert.equal(isImageId(crypto.randomUUID()), true);
  assert.equal(isImageId("db"), false);
  assert.equal(isImageId("../db"), false);
  assert.equal(isImageId(undefined), false);
});
