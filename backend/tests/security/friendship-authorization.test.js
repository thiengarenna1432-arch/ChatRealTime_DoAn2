import assert from "node:assert/strict";
import test from "node:test";
import Friend from "../../src/models/Friend.js";
import { checkFriendship } from "../../src/middlewares/friendMiddleware.js";

const currentUserId = "64b000000000000000000001";
const existingFriendId = "64b000000000000000000002";
const nonFriendId = "64b000000000000000000003";

const sortedPair = (a, b) => [String(a), String(b)].sort();

const createResponse = () => {
  const response = {
    statusCode: undefined,
    body: undefined,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };

  return response;
};

test("create group rejects non-friends even when recipientId is a friend", async (t) => {
  t.mock.method(Friend, "findOne", async (filter) => {
    const actualPair = sortedPair(filter.userA, filter.userB);
    const expectedPair = sortedPair(currentUserId, existingFriendId);

    return actualPair[0] === expectedPair[0] &&
      actualPair[1] === expectedPair[1]
      ? { _id: "friendship-record" }
      : null;
  });

  const req = {
    user: { _id: currentUserId },
    body: {
      type: "group",
      name: "Regression group",
      recipientId: existingFriendId,
      memberIds: [nonFriendId],
    },
  };
  const res = createResponse();
  let nextCalled = false;

  await checkFriendship(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, false, "middleware must not allow the request through");
  assert.equal(res.statusCode, 403);
  assert.deepEqual(res.body.notFriends, [nonFriendId]);
  assert.equal(
    Friend.findOne.mock.callCount(),
    2,
    "the recipient and every requested group member must be checked"
  );
});

test("create group still allows members who are all friends", async (t) => {
  t.mock.method(Friend, "findOne", async () => ({ _id: "friendship-record" }));

  const req = {
    user: { _id: currentUserId },
    body: {
      type: "group",
      name: "Valid regression group",
      memberIds: [existingFriendId, nonFriendId],
    },
  };
  const res = createResponse();
  let nextCalled = false;

  await checkFriendship(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, true);
  assert.equal(res.statusCode, undefined);
});

test("direct-message request with only a friend recipientId remains valid", async (t) => {
  t.mock.method(Friend, "findOne", async () => ({ _id: "friendship-record" }));

  const req = {
    user: { _id: currentUserId },
    body: { recipientId: existingFriendId },
  };
  const res = createResponse();
  let nextCalled = false;

  await checkFriendship(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, true);
  assert.equal(res.statusCode, undefined);
  assert.equal(Friend.findOne.mock.callCount(), 1);
});

test("rejects malformed memberIds before querying friendships", async (t) => {
  t.mock.method(Friend, "findOne", async () => ({ _id: "friendship-record" }));

  const req = {
    user: { _id: currentUserId },
    body: {
      recipientId: existingFriendId,
      memberIds: "not-an-array",
    },
  };
  const res = createResponse();
  let nextCalled = false;

  await checkFriendship(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 400);
  assert.equal(Friend.findOne.mock.callCount(), 0);
});

test("rejects the current user even when their ObjectId uses uppercase characters", async (t) => {
  t.mock.method(Friend, "findOne", async () => ({ _id: "friendship-record" }));

  const req = {
    user: { _id: currentUserId },
    body: { memberIds: [currentUserId.toUpperCase()] },
  };
  const res = createResponse();
  let nextCalled = false;

  await checkFriendship(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 400);
  assert.equal(Friend.findOne.mock.callCount(), 0);
});
