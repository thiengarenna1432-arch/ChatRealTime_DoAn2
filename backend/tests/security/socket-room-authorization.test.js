import assert from "node:assert/strict";
import test from "node:test";
import { io } from "socket.io-client";

const baseUrl = (process.env.SECURITY_TEST_BASE_URL || "http://localhost:5001").replace(/\/$/, "");
const outsiderToken = process.env.SECURITY_TEST_OUTSIDER_TOKEN;
const memberToken = process.env.SECURITY_TEST_MEMBER_TOKEN;
const conversationId = process.env.SECURITY_TEST_CONVERSATION_ID;
const socketTimeoutMs = 7000;

const missingConfig = [
  ["SECURITY_TEST_OUTSIDER_TOKEN", outsiderToken],
  ["SECURITY_TEST_MEMBER_TOKEN", memberToken],
  ["SECURITY_TEST_CONVERSATION_ID", conversationId],
].filter(([, value]) => !value).map(([name]) => name);

function waitForSocketReady(socket) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error("socket-ready event timed out")),
      socketTimeoutMs
    );

    socket.once("socket-ready", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

async function connectSocket(token, onSocketCreated) {
  const socket = io(baseUrl, {
    auth: { token },
    transports: ["websocket"],
    reconnection: false,
    timeout: socketTimeoutMs,
  });

  onSocketCreated?.(socket);

  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error("Socket connection timed out")),
        socketTimeoutMs
      );

      socket.once("connect", () => {
        clearTimeout(timer);
        resolve();
      });

      socket.once("connect_error", (error) => {
        clearTimeout(timer);
        reject(error);
      });
    });

    return socket;
  } catch (error) {
    socket.disconnect();
    throw error;
  }
}

function requestJoin(socket, targetConversationId) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error("join-conversation acknowledgement timed out")),
      socketTimeoutMs
    );

    socket.emit("join-conversation", targetConversationId, (result) => {
      clearTimeout(timer);
      resolve(result);
    });
  });
}

if (missingConfig.length > 0) {
  test("Socket.IO security regression configuration is present", () => {
    assert.fail(
      `Missing required environment variables: ${missingConfig.join(", ")}. See docs/security/chat-authorization-security-report.md.`
    );
  });
} else {
  test("outsider is denied access to a conversation Socket.IO room", async (t) => {
    const socket = await connectSocket(outsiderToken);
    t.after(() => socket.disconnect());

    const result = await requestJoin(socket, conversationId);

    assert.equal(result?.ok, false);
    assert.equal(
      result?.message,
      "Bạn không có quyền tham gia cuộc trò chuyện này."
    );
  });

  test("legitimate member can join their conversation Socket.IO room", async (t) => {
    const socket = await connectSocket(memberToken);
    t.after(() => socket.disconnect());

    const result = await requestJoin(socket, conversationId);

    assert.equal(result?.ok, true);
    assert.equal(result?.conversationId, conversationId);
  });

  test("server emits socket-ready after restoring conversation rooms", async (t) => {
    let readyPromise;
    const socket = await connectSocket(memberToken, (createdSocket) => {
      readyPromise = waitForSocketReady(createdSocket);
    });
    t.after(() => socket.disconnect());

    await readyPromise;
  });
}
