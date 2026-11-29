import assert from "node:assert/strict";
import test from "node:test";

const baseUrl = (process.env.SECURITY_TEST_BASE_URL || "http://localhost:5001").replace(/\/$/, "");
const outsiderToken = process.env.SECURITY_TEST_OUTSIDER_TOKEN;
const memberToken = process.env.SECURITY_TEST_MEMBER_TOKEN;
const conversationId = process.env.SECURITY_TEST_CONVERSATION_ID;

const missingConfig = [
  ["SECURITY_TEST_OUTSIDER_TOKEN", outsiderToken],
  ["SECURITY_TEST_MEMBER_TOKEN", memberToken],
  ["SECURITY_TEST_CONVERSATION_ID", conversationId],
].filter(([, value]) => !value).map(([name]) => name);

function authHeaders(token) {
  return { Authorization: `Bearer ${token}` };
}

async function readJson(response) {
  return response.json().catch(() => ({}));
}

if (missingConfig.length > 0) {
  test("security regression configuration is present", () => {
    assert.fail(
      `Missing required environment variables: ${missingConfig.join(", ")}. See docs/security/chat-authorization-security-report.md.`
    );
  });
} else {
  test("outsider cannot read conversation history", async () => {
    const response = await fetch(
      `${baseUrl}/api/conversations/${conversationId}/messages?limit=50`,
      { headers: authHeaders(outsiderToken) }
    );
    const body = await readJson(response);

    assert.equal(response.status, 404);
    assert.equal(
      body.message,
      "Conversation không tồn tại hoặc bạn không có quyền truy cập"
    );
    assert.equal(body.messages, undefined);
  });

  test("outsider cannot mark conversation as seen", async () => {
    const response = await fetch(
      `${baseUrl}/api/conversations/${conversationId}/seen`,
      {
        method: "PATCH",
        headers: authHeaders(outsiderToken),
      }
    );
    const body = await readJson(response);

    assert.equal(response.status, 404);
    assert.equal(
      body.message,
      "Conversation không tồn tại hoặc bạn không có quyền truy cập"
    );
  });

  test("outsider cannot send a group message", async () => {
    const response = await fetch(`${baseUrl}/api/messages/group`, {
      method: "POST",
      headers: {
        ...authHeaders(outsiderToken),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        conversationId,
        content: "[SECURITY REGRESSION] outsider send must be rejected",
      }),
    });
    const body = await readJson(response);

    assert.equal(response.status, 403);
    assert.equal(body.message, "Bạn không ở trong group này.");
  });

  test("legitimate member can read conversation history", async () => {
    const response = await fetch(
      `${baseUrl}/api/conversations/${conversationId}/messages?limit=50`,
      { headers: authHeaders(memberToken) }
    );
    const body = await readJson(response);

    assert.equal(response.status, 200);
    assert.ok(Array.isArray(body.messages));
  });

  test("legitimate member can use mark-as-seen endpoint", async () => {
    const response = await fetch(
      `${baseUrl}/api/conversations/${conversationId}/seen`,
      {
        method: "PATCH",
        headers: authHeaders(memberToken),
      }
    );
    const body = await readJson(response);

    assert.equal(response.status, 200);
    assert.ok(
      typeof body.message === "string",
      "Expected the API to return a successful mark-as-seen response"
    );
  });
}
