import assert from "node:assert/strict";
import mongoose from "mongoose";
import { createServer } from "node:http";
import test from "node:test";
import { Server } from "socket.io";
import { io as createClient } from "socket.io-client";

import {
  emitNewMessage,
  MessagePersistenceError,
  messagePersistence,
} from "../../src/utils/messageHelper.js";
import { sendDirectMessage, sendGroupMessage } from "../../src/controllers/messageController.js";
import { io } from "../../src/socket/index.js";

const socketTimeoutMs = 5000;

const scenarios = [
  {
    name: "Direct image-only message",
    conversationType: "direct",
    content: undefined,
  },
  {
    name: "Direct text-plus-image message",
    conversationType: "direct",
    content: "Direct caption",
  },
  {
    name: "Group image-only message",
    conversationType: "group",
    content: undefined,
  },
  {
    name: "Group text-plus-image message",
    conversationType: "group",
    content: "Group caption",
  },
];

const connect = (client) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error("Socket.IO client connection timed out")),
      socketTimeoutMs
    );

    client.once("connect", () => {
      clearTimeout(timer);
      resolve();
    });
    client.once("connect_error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });

const joinRoom = (client, roomId) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error("Test room join timed out")),
      socketTimeoutMs
    );

    client.emit("join-test-room", roomId, (result) => {
      clearTimeout(timer);
      if (!result?.ok) {
        reject(new Error("Could not join the test conversation room"));
        return;
      }
      resolve();
    });
  });


const createResponse = () => {
  const response = { statusCode: null, body: null };
  response.status = (statusCode) => {
    response.statusCode = statusCode;
    return response;
  };
  response.json = (body) => {
    response.body = body;
    return response;
  };
  return response;
};

test("Direct controller does not emit new-message when persistence fails", async (t) => {
  t.mock.method(messagePersistence, "persist", async () => {
    throw new Error("database unavailable");
  });

  let emitCalls = 0;
  t.mock.method(io, "to", () => ({
    emit: () => {
      emitCalls += 1;
    },
  }));

  const response = createResponse();
  await sendDirectMessage(
    {
      body: { recipientId: "invalid-recipient-id", content: "message" },
      user: { _id: new mongoose.Types.ObjectId() },
    },
    response
  );

  assert.equal(response.statusCode, 500);
  assert.equal(response.body.message, "Lỗi hệ thống");
  assert.equal(emitCalls, 0);
});

test("Group controller does not emit new-message when persistence fails", async (t) => {
  t.mock.method(messagePersistence, "persist", async () => {
    throw new MessagePersistenceError(
      404,
      "Không tìm thấy cuộc trò chuyện"
    );
  });

  let emitCalls = 0;
  t.mock.method(io, "to", () => ({
    emit: () => {
      emitCalls += 1;
    },
  }));

  const response = createResponse();
  await sendGroupMessage(
    {
      body: { conversationId: "invalid-conversation-id", content: "message" },
      user: { _id: new mongoose.Types.ObjectId() },
    },
    response
  );

  assert.equal(response.statusCode, 404);
  assert.equal(response.body.message, "Không tìm thấy cuộc trò chuyện");
  assert.equal(emitCalls, 0);
});

for (const scenario of scenarios) {
  test(`new-message delivers imgUrl to a room member: ${scenario.name}`, async (t) => {
    const httpServer = createServer();
    const socketServer = new Server(httpServer, {
      transports: ["websocket"],
    });

    socketServer.on("connection", (socket) => {
      socket.on("join-test-room", async (roomId, acknowledge) => {
        await socket.join(roomId);
        acknowledge?.({ ok: true });
      });
    });

    await new Promise((resolve) => httpServer.listen(0, "127.0.0.1", resolve));
    const address = httpServer.address();
    const client = createClient(`http://127.0.0.1:${address.port}`, {
      transports: ["websocket"],
      reconnection: false,
    });

    t.after(async () => {
      client.disconnect();
      await new Promise((resolve) => socketServer.close(resolve));
    });

    await connect(client);

    const conversationId = "conversation-room-image-test";
    await joinRoom(client, conversationId);

    const imgUrl = `https://res.cloudinary.com/demo/image/upload/chat/${scenario.conversationType}.jpg`;
    const message = {
      _id: `message-${scenario.conversationType}-image-test`,
      conversationId,
      content: scenario.content,
      imgUrl,
      senderId: "sender-test-id",
    };
    const conversation = {
      _id: conversationId,
      unreadCounts: new Map([["recipient-test-id", 1]]),
      lastMessage: {
        _id: message._id,
        content: scenario.content,
        imgUrl,
        senderId: message.senderId,
      },
      lastMessageAt: new Date("2026-12-05T10:00:00.000Z"),
    };

    const receivedMessage = new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error("new-message event was not received")),
        socketTimeoutMs
      );
      client.once("new-message", (payload) => {
        clearTimeout(timer);
        resolve(payload);
      });
    });

    emitNewMessage(socketServer, conversation, message);

    const payload = await receivedMessage;
    assert.equal(payload.message.imgUrl, imgUrl);
    assert.equal(payload.message.content, scenario.content);
    assert.equal(payload.conversation.lastMessage.imgUrl, imgUrl);
    assert.equal(payload.conversation.lastMessage._id, message._id);
    assert.deepEqual(payload.unreadCounts, { "recipient-test-id": 1 });
  });
}
