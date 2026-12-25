import assert from "node:assert/strict";
import test from "node:test";
import { imageService } from "../../src/services/imageService.js";
import {
  sendDirectMessage,
  sendGroupMessage,
} from "../../src/controllers/messageController.js";
import { messagePersistence } from "../../src/utils/messageHelper.js";
import { io } from "../../src/socket/index.js";

const userId = "64b000000000000000000002";
const conversationId = "64b000000000000000000001";
const imgUrl = "https://res.cloudinary.com/demo/image/upload/v1/moji_chat/messages/chat";
const claims = {
  imgUrl,
  publicId: "moji_chat/messages/chat",
  userId,
  conversationId,
  exp: Math.floor(Date.now() / 1000) + 600,
};

const response = () => ({
  statusCode: undefined,
  body: undefined,
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});

const setupImageProof = (t) => {
  t.mock.method(imageService, "claimImageUploadProof", async () => claims);
  t.mock.method(imageService, "markImageUploadConsumed", async () => ({ modifiedCount: 1 }));
  return t.mock.method(imageService, "deleteUploadedImage", async () => ({ result: "ok" }));
};

const request = (extra = {}) => ({
  user: { _id: userId },
  body: {
    conversationId,
    imgUrl,
    imageUploadToken: "signed-upload-proof",
    recipientId: "64b000000000000000000003",
    ...extra,
  },
});

test("direct message persistence failure deletes only the verified uploaded image", async (t) => {
  const cleanup = setupImageProof(t);
  t.mock.method(messagePersistence, "persist", async () => {
    throw new Error("database unavailable");
  });
  t.mock.method(io, "to", () => ({ emit() { assert.fail("must not emit on failed persistence"); } }));

  const res = response();
  await sendDirectMessage(request(), res);

  assert.equal(res.statusCode, 500);
  assert.equal(cleanup.mock.callCount(), 1);
  assert.deepEqual(cleanup.mock.calls[0].arguments[0], claims);
});

test("group message persistence failure deletes the verified image", async (t) => {
  const cleanup = setupImageProof(t);
  const persist = t.mock.method(messagePersistence, "persist", async (input) => {
    assert.equal(input.conversationType, "group");
    assert.equal(input.conversationId, conversationId);
    throw new Error("database unavailable");
  });
  t.mock.method(io, "to", () => ({ emit() { assert.fail("must not emit on failed persistence"); } }));

  const res = response();
  await sendGroupMessage(request(), res);

  assert.equal(res.statusCode, 500);
  assert.equal(persist.mock.callCount(), 1);
  assert.equal(cleanup.mock.callCount(), 1);
});

test("cleanup failure does not hide the original persistence failure", async (t) => {
  t.mock.method(imageService, "claimImageUploadProof", async () => claims);
  const cleanup = t.mock.method(imageService, "deleteUploadedImage", async () => {
    throw new Error("Cloudinary delete unavailable");
  });
  t.mock.method(messagePersistence, "persist", async () => {
    throw new Error("database unavailable");
  });

  const res = response();
  await sendDirectMessage(request(), res);

  assert.equal(res.statusCode, 500);
  assert.equal(res.body.message, "Lỗi hệ thống");
  assert.equal(cleanup.mock.callCount(), 1);
});

test("successful persistence keeps the image and does not run cleanup", async (t) => {
  const cleanup = setupImageProof(t);
  const persistedConversation = {
    _id: conversationId,
    lastMessage: { imgUrl },
    unreadCounts: new Map(),
  };
  t.mock.method(messagePersistence, "persist", async () => ({
    message: { _id: "message-id", imgUrl },
    conversation: persistedConversation,
  }));
  t.mock.method(io, "to", () => ({ emit() {} }));

  const res = response();
  await sendDirectMessage(request(), res);

  assert.equal(res.statusCode, 201);
  assert.equal(cleanup.mock.callCount(), 0);
});

test("image message without a valid server proof is rejected before persistence", async (t) => {
  t.mock.method(imageService, "claimImageUploadProof", async () => null);
  const persist = t.mock.method(messagePersistence, "persist", async () => {
    assert.fail("persistence must not run");
  });
  const cleanup = t.mock.method(imageService, "deleteUploadedImage", async () => {
    assert.fail("unverified public IDs must never be deleted");
  });

  const res = response();
  await sendDirectMessage(request(), res);

  assert.equal(res.statusCode, 400);
  assert.equal(persist.mock.callCount(), 0);
  assert.equal(cleanup.mock.callCount(), 0);
});
