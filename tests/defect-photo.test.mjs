import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import ts from "typescript";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import * as policy from "../src/lib/defect-photo.ts";
const sandbox = {
  exports: {},
  Buffer,
  require(name) {
    if (name === "sharp") return { default: sharp };
    if (name === "./defect-photo") return policy;
    throw Error("Unexpected import");
  },
};
runInNewContext(
  ts.transpileModule(
    readFileSync(
      new URL("../src/lib/defect-photo-server.ts", import.meta.url),
      "utf8",
    ),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText,
  sandbox,
);
const { normalizeDefectPhoto, boundedPhotoBody } = sandbox.exports;
test("normalization rotates, limits dimensions and discards metadata; identical retry is deterministic", async () => {
  const input = await sharp({
    create: { width: 1800, height: 800, channels: 3, background: "red" },
  })
    .jpeg()
    .withMetadata({ orientation: 6 })
    .toBuffer();
  const first = await normalizeDefectPhoto(input);
  const retry = await normalizeDefectPhoto(input);
  assert.deepEqual(first, retry);
  assert(first.length <= policy.photoStoredLimit);
  const meta = await sharp(first).metadata();
  assert.equal(meta.width, 711);
  assert.equal(meta.height, 1600);
  assert.equal(meta.format, "jpeg");
  assert.equal(meta.isProgressive, false);
  assert.equal(meta.exif, undefined);
  assert.equal(meta.icc, undefined);
  assert.equal(meta.orientation, undefined);
  assert.equal(first.readUInt16BE(0), 0xffd8);
  assert.equal(first.readUInt16BE(first.length - 2), 0xffd9);
});
test("reject non-JPEG, truncated image and oversize dimensions", async () => {
  const fixture = sharp({
    create: { width: 24, height: 24, channels: 3, background: "blue" },
  });
  const image = await fixture.jpeg().toBuffer();
  const bad = [
    Buffer.from("<svg/>"),
    await fixture.clone().png().toBuffer(),
    image.subarray(0, image.length - 10),
    await sharp({
      create: { width: 4100, height: 4100, channels: 3, background: "red" },
    })
      .jpeg()
      .toBuffer(),
  ];
  for (const bytes of bad) await assert.rejects(normalizeDefectPhoto(bytes));
});
test("body cap applies to declared and streamed length", async () => {
  function request(body, headers) {
    return new Request("https://example.test/", {
      method: "POST",
      body,
      headers,
    });
  }
  const fixture = Buffer.from("photo");
  assert.deepEqual(await boundedPhotoBody(request(fixture, {})), fixture);
  await assert.rejects(
    boundedPhotoBody(
      request(fixture, {
        "content-length": String(policy.photoInputLimit + 1),
      }),
    ),
  );
  await assert.rejects(
    boundedPhotoBody(request(Buffer.alloc(policy.photoInputLimit + 1), {})),
  );
});
