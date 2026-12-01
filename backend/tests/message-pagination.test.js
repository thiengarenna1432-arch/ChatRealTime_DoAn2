import assert from "node:assert/strict";
import test from "node:test";
import { parseMessagePagination } from "../src/utils/messagePagination.js";

test("message pagination accepts the supported page-size range", () => {
  assert.deepEqual(parseMessagePagination("1", undefined), {
    pageSize: 1,
    cursorDate: null,
  });
  assert.deepEqual(parseMessagePagination("100", ""), {
    pageSize: 100,
    cursorDate: null,
  });
});

test("message pagination rejects invalid or unbounded page sizes", () => {
  for (const limit of ["0", "-1", "1.5", "101", "not-a-number"]) {
    assert.ok(parseMessagePagination(limit, undefined).error, limit);
  }
});

test("message pagination rejects malformed cursors and accepts ISO dates", () => {
  assert.ok(parseMessagePagination("50", "not-a-date").error);
  assert.deepEqual(
    parseMessagePagination("50", "2026-01-02T03:04:05.000Z"),
    {
      pageSize: 50,
      cursorDate: new Date("2026-01-02T03:04:05.000Z"),
    }
  );
});
