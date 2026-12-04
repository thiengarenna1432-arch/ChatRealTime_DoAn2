import assert from "node:assert/strict";
import test from "node:test";
import { v2 as cloudinary } from "cloudinary";
import {
  CHAT_IMAGE_MIME_TYPES,
  detectImageMimeType,
  handleChatImageUploadError,
  uploadChatImageFromBuffer,
  uploadImageFromBuffer,
  validateChatImage,
} from "../src/middlewares/uploadMiddleware.js";

const response = () => ({
  statusCode: undefined,
  body: undefined,
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});

const samples = [
  ["JPEG", "image/jpeg", Buffer.from([0xff, 0xd8, 0xff, 0xe0])],
  ["PNG", "image/png", Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
  ["WebP", "image/webp", Buffer.from("RIFF0000WEBP", "ascii")],
  ["GIF", "image/gif", Buffer.from("GIF89a", "ascii")],
];

test("chat image MIME allowlist is restricted to supported raster formats", () => {
  assert.deepEqual(CHAT_IMAGE_MIME_TYPES, ["image/jpeg", "image/png", "image/webp", "image/gif"]);
});

for (const [name, mime, buffer] of samples) {
  test(`detects ${name} from its file signature`, () => {
    assert.equal(detectImageMimeType(buffer), mime);
  });

  test(`accepts ${name} when declared MIME matches its signature`, () => {
    const req = { file: { buffer, mimetype: mime } };
    const res = response();
    let called = false;
    validateChatImage(req, res, () => { called = true; });
    assert.equal(called, true);
    assert.equal(req.file.detectedMimeType, mime);
    assert.equal(res.statusCode, undefined);
  });
}

test("rejects missing files", () => {
  const res = response();
  let called = false;
  validateChatImage({ file: undefined }, res, () => { called = true; });
  assert.equal(called, false);
  assert.equal(res.statusCode, 400);
});

test("rejects unknown signatures and MIME/signature mismatches", () => {
  for (const file of [
    { buffer: Buffer.from("not an image"), mimetype: "image/png" },
    { buffer: samples[0][2], mimetype: "image/png" },
  ]) {
    const res = response();
    let called = false;
    validateChatImage({ file }, res, () => { called = true; });
    assert.equal(called, false);
    assert.equal(res.statusCode, 415);
  }
});

test("maps Multer size, count, and MIME errors to client responses", () => {
  for (const [error, expected] of [
    [{ code: "LIMIT_FILE_SIZE" }, 413],
    [{ code: "LIMIT_FILE_COUNT" }, 400],
    [{ code: "LIMIT_UNEXPECTED_FILE" }, 400],
    [{ code: "IMAGE_TYPE_NOT_ALLOWED", message: "Unsupported image" }, 415],
  ]) {
    const res = response();
    handleChatImageUploadError(error, {}, res, () => assert.fail("must be handled"));
    assert.equal(res.statusCode, expected);
  }
});

test("forwards unrelated errors to Express", () => {
  const error = new Error("unexpected");
  let forwarded;
  handleChatImageUploadError(error, {}, response(), (nextError) => { forwarded = nextError; });
  assert.equal(forwarded, error);
});

test("chat upload uses a separate Cloudinary folder and no avatar crop", async (t) => {
  let options;
  let uploadedBuffer;
  t.mock.method(cloudinary.uploader, "upload_stream", (value, callback) => {
    options = value;
    return { end(buffer) {
      uploadedBuffer = buffer;
      callback(null, { secure_url: "https://example.test/chat.png", public_id: "chat/image" });
    } };
  });

  const buffer = Buffer.from("image bytes");
  await uploadChatImageFromBuffer(buffer);
  assert.equal(options.folder, "moji_chat/messages");
  assert.equal(options.resource_type, "image");
  assert.equal("transformation" in options, false);
  assert.equal(uploadedBuffer, buffer);
});

test("avatar upload retains its existing Cloudinary folder and transformation", async (t) => {
  let options;
  t.mock.method(cloudinary.uploader, "upload_stream", (value, callback) => {
    options = value;
    return { end() {
      callback(null, { secure_url: "https://example.test/avatar.png", public_id: "avatar/image" });
    } };
  });

  await uploadImageFromBuffer(Buffer.from("avatar bytes"));
  assert.equal(options.folder, "moji_chat/avatars");
  assert.deepEqual(options.transformation, [{ width: 200, height: 200, crop: "fill" }]);
});
