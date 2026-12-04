import assert from "node:assert/strict";
import { createServer } from "node:http";
import express from "express";
import test from "node:test";
import Conversation from "../../src/models/Conversation.js";
import { imageService } from "../../src/services/imageService.js";
import imageRoute from "../../src/routes/imageRoute.js";

const conversationId = "64b000000000000000000001";
const userId = "64b000000000000000000002";
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const startApi = async (t) => {
  const app = express();
  // server.js applies protectedRoute globally before private routers.
  // This test injects an authenticated user to isolate the image API behavior.
  app.use((req, _res, next) => {
    req.user = { _id: userId };
    next();
  });
  app.use("/api/images", imageRoute);
  app.use((error, _req, res, _next) => {
    res.status(500).json({ message: error.message });
  });

  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve, reject) => {
    server.closeAllConnections();
    server.close((error) => error ? reject(error) : resolve());
  }));
  return `http://127.0.0.1:${server.address().port}`;
};

const uploadRequest = async (baseUrl, id = conversationId, file = png) => {
  const form = new FormData();
  if (file !== null) {
    form.append("file", new Blob([file], { type: "image/png" }), "image.png");
  }
  return fetch(`${baseUrl}/api/images/chat/${id}`, {
    method: "POST",
    body: form,
  });
};

const mockMembership = (t, result = { _id: conversationId }) =>
  t.mock.method(Conversation, "exists", async () => result);

const mockUpload = (t, implementation = async () => ({
  imgUrl: "https://res.cloudinary.com/demo/image/upload/chat.png",
  publicId: "moji_chat/messages/chat",
  imageUploadToken: "signed-test-proof",
})) => t.mock.method(imageService, "uploadConversationImage", implementation);

test("participant can upload a direct/group conversation image and receives imgUrl", async (t) => {
  let uploadedBuffer;
  mockMembership(t);
  mockUpload(t, async (buffer) => {
    uploadedBuffer = buffer;
    return {
      imgUrl: "https://res.cloudinary.com/demo/image/upload/chat.png",
      imageUploadToken: "signed-test-proof",
    };
  });
  const baseUrl = await startApi(t);

  const response = await uploadRequest(baseUrl);
  const body = await response.json();

  assert.equal(response.status, 201);
  assert.equal(body.imgUrl, "https://res.cloudinary.com/demo/image/upload/chat.png");
  assert.equal(body.imageUploadToken, "signed-test-proof");
  assert.deepEqual(uploadedBuffer, png);
});

test("outsider is rejected before Multer and Cloudinary upload", async (t) => {
  mockMembership(t, null);
  const upload = mockUpload(t);
  const baseUrl = await startApi(t);

  const response = await uploadRequest(baseUrl);
  const body = await response.json();

  assert.equal(response.status, 404);
  assert.equal(body.message, "Conversation không tồn tại hoặc bạn không có quyền truy cập");
  assert.equal(upload.mock.callCount(), 0);
});

test("invalid conversation ID is rejected without querying membership", async (t) => {
  const membership = mockMembership(t);
  mockUpload(t);
  const baseUrl = await startApi(t);

  const response = await uploadRequest(baseUrl, "not-an-object-id");

  assert.equal(response.status, 404);
  assert.equal(membership.mock.callCount(), 0);
});

test("missing file is rejected", async (t) => {
  mockMembership(t);
  const upload = mockUpload(t);
  const baseUrl = await startApi(t);

  const response = await uploadRequest(baseUrl, conversationId, null);
  const body = await response.json();

  assert.equal(response.status, 400);
  assert.equal(body.message, "Vui lòng chọn một ảnh.");
  assert.equal(upload.mock.callCount(), 0);
});

test("file with a false image signature is rejected", async (t) => {
  mockMembership(t);
  const upload = mockUpload(t);
  const baseUrl = await startApi(t);

  const response = await uploadRequest(baseUrl, conversationId, Buffer.from("not an image"));
  assert.equal(response.status, 415);
  assert.equal(upload.mock.callCount(), 0);
});

test("unsupported MIME type is rejected by Multer", async (t) => {
  mockMembership(t);
  const upload = mockUpload(t);
  const baseUrl = await startApi(t);
  const form = new FormData();
  form.append("file", new Blob([png], { type: "image/svg+xml" }), "image.svg");

  const response = await fetch(`${baseUrl}/api/images/chat/${conversationId}`, {
    method: "POST",
    body: form,
  });

  assert.equal(response.status, 415);
  assert.equal(upload.mock.callCount(), 0);
});

test("oversized file is rejected with 413", async (t) => {
  mockMembership(t);
  const upload = mockUpload(t);
  const baseUrl = await startApi(t);

  const response = await uploadRequest(
    baseUrl,
    conversationId,
    Buffer.alloc(5 * 1024 * 1024 + 1, 0x41)
  );

  assert.equal(response.status, 413);
  assert.equal(upload.mock.callCount(), 0);
});

test("arbitrary URL in the request body is not accepted as an upload", async (t) => {
  mockMembership(t);
  const upload = mockUpload(t);
  const baseUrl = await startApi(t);

  const response = await fetch(`${baseUrl}/api/images/chat/${conversationId}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ imgUrl: "https://example.test/attacker.png" }),
  });

  assert.equal(response.status, 400);
  assert.equal(upload.mock.callCount(), 0);
});

test("Cloudinary/service failure returns a controlled server error", async (t) => {
  mockMembership(t);
  mockUpload(t, async () => { throw new Error("Cloudinary unavailable"); });
  const baseUrl = await startApi(t);

  const response = await uploadRequest(baseUrl);
  const body = await response.json();

  assert.equal(response.status, 500);
  assert.equal(body.message, "Không thể tải ảnh lên lúc này.");
});
