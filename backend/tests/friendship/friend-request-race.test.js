import assert from "node:assert/strict";
import test from "node:test";
import mongoose from "mongoose";

import Friend from "../../src/models/Friend.js";
import FriendRequest from "../../src/models/FriendRequest.js";
import User from "../../src/models/User.js";
import {
  acceptFriendRequest,
  sendFriendRequest,
} from "../../src/controllers/friendController.js";

const userA = "64b000000000000000000001";
const userB = "64b000000000000000000002";
const requestId = "64b000000000000000000003";
const expectedPairKey = [userA, userB].sort().join(":");

const createResponse = () => ({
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
});

const createBarrier = (expectedArrivals) => {
  let arrivals = 0;
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });

  return async () => {
    arrivals += 1;
    if (arrivals === expectedArrivals) release();
    await gate;
  };
};

const duplicateKeyError = () =>
  Object.assign(new Error("E11000 duplicate key error"), { code: 11000 });

const runSendRequest = async (from, to, message = "race test") => {
  const req = { user: { _id: from }, body: { to, message } };
  const res = createResponse();
  await sendFriendRequest(req, res);
  return res;
};

const installSendRequestPrechecks = (t, findOne) => {
  t.mock.method(User, "exists", async () => ({ _id: userB }));
  t.mock.method(Friend, "findOne", async () => null);
  t.mock.method(FriendRequest, "findOne", findOne);
};

test("FriendRequest schema creates a canonical pairKey and protects it with a partial unique index", async () => {
  const request = new FriendRequest({
    from: new mongoose.Types.ObjectId(userB),
    to: new mongoose.Types.ObjectId(userA),
    message: "schema test",
  });

  await request.validate();

  assert.equal(request.pairKey, expectedPairKey);

  const pairKeyIndex = FriendRequest.schema.indexes().find(
    ([fields]) => fields.pairKey === 1
  );

  assert.ok(pairKeyIndex, "pairKey index must be declared");
  assert.equal(pairKeyIndex[1].unique, true);
  assert.deepEqual(pairKeyIndex[1].partialFilterExpression, {
    pairKey: { $type: "string" },
  });
});

test("RC01: opposite-direction concurrent requests store only one canonical pair", async (t) => {
  const meetAtCheck = createBarrier(2);
  const storedRequests = new Map();

  installSendRequestPrechecks(t, async () => {
    await meetAtCheck();
    return null;
  });

  t.mock.method(FriendRequest, "create", async (document) => {
    if (storedRequests.has(document.pairKey)) throw duplicateKeyError();

    const record = {
      ...document,
      _id: `request-${storedRequests.size + 1}`,
    };
    storedRequests.set(document.pairKey, record);
    return record;
  });

  const responses = await Promise.all([
    runSendRequest(userA, userB, "A to B"),
    runSendRequest(userB, userA, "B to A"),
  ]);

  assert.deepEqual(
    responses.map((response) => response.statusCode).sort(),
    [201, 409]
  );
  assert.equal(storedRequests.size, 1);
  assert.equal(storedRequests.get(expectedPairKey).pairKey, expectedPairKey);

  const winner = storedRequests.get(expectedPairKey);
  assert.ok(
    (winner.from === userA && winner.to === userB) ||
      (winner.from === userB && winner.to === userA),
    "the saved request must preserve the winning sender and recipient"
  );
});

test("RC02: identical concurrent requests return conflict instead of HTTP 500", async (t) => {
  const meetAtCheck = createBarrier(2);
  const storedRequests = new Map();

  installSendRequestPrechecks(t, async () => {
    await meetAtCheck();
    return null;
  });

  t.mock.method(FriendRequest, "create", async (document) => {
    if (storedRequests.has(document.pairKey)) throw duplicateKeyError();
    storedRequests.set(document.pairKey, { _id: "created-request", ...document });
    return storedRequests.get(document.pairKey);
  });

  const responses = await Promise.all([
    runSendRequest(userA, userB),
    runSendRequest(userA, userB),
  ]);

  assert.deepEqual(
    responses.map((response) => response.statusCode).sort(),
    [201, 409]
  );
  assert.equal(storedRequests.size, 1);
  assert.equal(
    responses.find((response) => response.statusCode === 409).body.message,
    "Đã có lời mời kết bạn đang chờ"
  );
});

test("RC03: simultaneous acceptance creates one friendship and returns conflict to the loser", async (t) => {
  const meetAtFriendCheck = createBarrier(2);
  const pendingRequest = { _id: requestId, from: userA, to: userB };
  const storedFriendPairs = new Set();
  let deletedRequestCount = 0;

  t.mock.method(FriendRequest, "findById", async () => pendingRequest);
  t.mock.method(Friend, "findOne", async () => {
    await meetAtFriendCheck();
    return null;
  });
  t.mock.method(Friend, "create", async (document) => {
    const key = [String(document.userA), String(document.userB)].sort().join(":");
    if (storedFriendPairs.has(key)) throw duplicateKeyError();
    storedFriendPairs.add(key);
    return { _id: "created-friend", ...document };
  });
  t.mock.method(FriendRequest, "findByIdAndDelete", async () => {
    deletedRequestCount += 1;
    return pendingRequest;
  });
  t.mock.method(User, "findById", () => ({
    select() {
      return {
        lean: async () => ({
          _id: userA,
          displayName: "User A",
          avatarUrl: null,
        }),
      };
    },
  }));

  const accept = async () => {
    const req = { params: { requestId }, user: { _id: userB } };
    const res = createResponse();
    await acceptFriendRequest(req, res);
    return res;
  };

  const responses = await Promise.all([accept(), accept()]);

  assert.deepEqual(
    responses.map((response) => response.statusCode).sort(),
    [200, 409]
  );
  assert.equal(storedFriendPairs.size, 1);
  assert.equal(deletedRequestCount, 1);
  assert.equal(
    responses.find((response) => response.statusCode === 409).body.message,
    "Lời mời đã được xử lý hoặc hai người đã là bạn bè"
  );
});

test("RC04: an existing friendship prevents a new friend request", async (t) => {
  t.mock.method(User, "exists", async () => ({ _id: userB }));
  t.mock.method(Friend, "findOne", async () => ({ _id: "existing-friendship" }));
  t.mock.method(FriendRequest, "findOne", async () => null);
  const create = t.mock.method(FriendRequest, "create", async () => {
    throw new Error("create must not be called");
  });

  const response = await runSendRequest(userA, userB);

  assert.equal(response.statusCode, 400);
  assert.equal(response.body.message, "Hai người đã là bạn bè");
  assert.equal(create.mock.callCount(), 0);
});

test("RC05: a user cannot send a friend request to themselves", async (t) => {
  const exists = t.mock.method(User, "exists", async () => ({ _id: userA }));
  const create = t.mock.method(FriendRequest, "create", async () => null);

  const response = await runSendRequest(userA, userA);

  assert.equal(response.statusCode, 400);
  assert.equal(
    response.body.message,
    "Không thể gửi lời mời kết bạn cho chính mình"
  );
  assert.equal(exists.mock.callCount(), 0);
  assert.equal(create.mock.callCount(), 0);
});

test("RC06: a normal friend request stores sender, recipient and canonical pairKey", async (t) => {
  t.mock.method(User, "exists", async () => ({ _id: userB }));
  t.mock.method(Friend, "findOne", async () => null);
  t.mock.method(FriendRequest, "findOne", async () => null);

  let createdDocument;
  t.mock.method(FriendRequest, "create", async (document) => {
    createdDocument = document;
    return { _id: requestId, ...document };
  });

  const response = await runSendRequest(userB, userA, "hello");

  assert.equal(response.statusCode, 201);
  assert.equal(createdDocument.from, userB);
  assert.equal(createdDocument.to, userA);
  assert.equal(createdDocument.pairKey, expectedPairKey);
  assert.equal(createdDocument.message, "hello");
});
