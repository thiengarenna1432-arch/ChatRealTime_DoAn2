import assert from "node:assert/strict";
import test from "node:test";
import {
  createMessageCursor,
  parseMessagePagination,
} from "../../src/utils/messagePagination.js";

test("message pagination accepts the supported page-size range", () => {
  assert.deepEqual(parseMessagePagination("1", undefined), {
    pageSize: 1,
    cursor: null,
  });
  assert.deepEqual(parseMessagePagination("100", ""), {
    pageSize: 100,
    cursor: null,
  });
});

test("message pagination rejects invalid or unbounded page sizes", () => {
  for (const limit of ["0", "-1", "1.5", "101", "not-a-number"]) {
    assert.ok(parseMessagePagination(limit, undefined).error, limit);
  }
});

test("message pagination rejects malformed and legacy timestamp-only cursors", () => {
  assert.ok(parseMessagePagination("50", "not-a-date").error);
  assert.ok(parseMessagePagination("50", "2026-01-02T03:04:05.000Z").error);
});

test("message cursors preserve both timestamp and id for tied timestamps", () => {
  const message = {
    _id: "65a000000000000000000001",
    createdAt: new Date("2026-01-02T03:04:05.000Z"),
  };

  const cursor = createMessageCursor(message);

  assert.deepEqual(parseMessagePagination("50", cursor), {
    pageSize: 50,
    cursor: {
      createdAt: message.createdAt,
      id: message._id,
    },
  });
  assert.ok(
    parseMessagePagination(
      "50",
      "eyJjcmVhdGVkQXQiOiJub3QtYS1kYXRlIiwiaWQiOiJub3QtaWQifQ"
    ).error
  );
});
