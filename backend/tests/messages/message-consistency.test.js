import assert from "node:assert/strict";
import mongoose from "mongoose";
import test from "node:test";
import dotenv from "dotenv";

dotenv.config();

import Conversation from "../../src/models/Conversation.js";
import Message from "../../src/models/Message.js";
import { validateMessagePayload } from "../../src/controllers/messageController.js";
import {
  buildConversationCounterUpdate,
  buildNewestMessageFilter,
  markConversationAsSeenIfUnchanged,
  persistMessageTransaction,
} from "../../src/utils/messageHelper.js";

const testMongoUri = process.env.MESSAGE_CONSISTENCY_TEST_MONGODB_URI;
const skippedReason =
  "Set MESSAGE_CONSISTENCY_TEST_MONGODB_URI to an isolated MongoDB test database to run integration cases.";

const parseMongoTarget = (uri) => {
  const match = uri?.trim().match(
    /^(mongodb(?:\+srv)?):\/\/([^/?#]+)(?:\/([^?]*))?(?:\?.*)?$/i
  );

  if (!match) {
    throw new Error("Invalid MongoDB connection string.");
  }

  const [, protocol, authority, databasePath = ""] = match;
  const hosts = authority
    .slice(authority.lastIndexOf("@") + 1)
    .split(",")
    .map((host) => host.trim().toLowerCase())
    .sort()
    .join(",");
  const databaseName = decodeURIComponent(databasePath.split("/")[0] || "");

  if (!hosts || !databaseName) {
    throw new Error(
      "MongoDB connection string must include hosts and a database name."
    );
  }

  return {
    target: `${protocol.toLowerCase()}://${hosts}/${databaseName}`,
    databaseName,
  };
};

if (testMongoUri) {
  test.before(async () => {
    const testTarget = parseMongoTarget(testMongoUri);
    const databaseName = testTarget.databaseName;

    if (!databaseName || !/test/i.test(databaseName)) {
      throw new Error(
        "The consistency-test database name must contain 'test'."
      );
    }

    const applicationUri =
      process.env.MONGODB_CONNECTIONSTRING || process.env.MONGODB_URI;

    if (
      applicationUri &&
      parseMongoTarget(applicationUri).target === testTarget.target
    ) {
      throw new Error(
        "Refusing to run consistency tests against the application's configured database."
      );
    }

    await mongoose.connect(testMongoUri, {
      serverSelectionTimeoutMS: 10000,
    });

    const hello = await mongoose.connection.db.admin().command({ hello: 1 });
    if (!hello.setName && hello.msg !== "isdbgrid") {
      throw new Error(
        "Message consistency integration tests require a replica set or sharded MongoDB deployment."
      );
    }
  });

  test.after(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  });
}

const databaseTest = (name, fn) =>
  test(
    name,
    {
      skip: testMongoUri ? false : skippedReason,
      timeout: 60000,
    },
    fn
  );

const createGroupFixture = async (t, participantCount = 3) => {
  const participantIds = Array.from(
    { length: participantCount },
    () => new mongoose.Types.ObjectId()
  );

  const conversation = await Conversation.create({
    type: "group",
    participants: participantIds.map((userId) => ({
      userId,
      joinedAt: new Date(),
    })),
    unreadCounts: new Map(),
  });

  t.after(async () => {
    await Message.deleteMany({ conversationId: conversation._id });
    await Conversation.deleteOne({ _id: conversation._id });
  });

  return { conversation, participantIds };
};

const sendGroupMessage = (conversationId, senderId, content, imgUrl) =>
  persistMessageTransaction({
    conversationType: "group",
    conversationId,
    senderId,
    content,
    imgUrl,
  });

test("message payload accepts trusted Cloudinary image-only and text-plus-image messages", () => {
  const imageUrl = "https://res.cloudinary.com/demo/image/upload/chat/photo.jpg";
  assert.deepEqual(validateMessagePayload("", imageUrl), { content: undefined, imgUrl: imageUrl });
  assert.deepEqual(validateMessagePayload(" Caption ", imageUrl), { content: "Caption", imgUrl: imageUrl });
  assert.equal(validateMessagePayload("", "").error, "Tin nhắn phải có nội dung hoặc hình ảnh");
  assert.ok(validateMessagePayload("Caption", "https://example.com/photo.jpg").error);
  assert.ok(validateMessagePayload("Caption", "https://res.cloudinary.com.evil.test/demo/image/upload/photo.jpg").error);
  assert.ok(validateMessagePayload("Caption", "http://res.cloudinary.com/demo/image/upload/photo.jpg").error);
  assert.ok(validateMessagePayload("Caption", "https://user@res.cloudinary.com/demo/image/upload/photo.jpg").error);
});

test("MongoDB target parser handles Atlas replica-set and SRV URIs", () => {
  const replicaSetTarget = parseMongoTarget(
    "mongodb://test-user:p%40ss@atlas-00.example.mongodb.net:27017,atlas-01.example.mongodb.net:27017/chatrealtime_test?ssl=true&replicaSet=rs0"
  );

  assert.deepEqual(replicaSetTarget, {
    target:
      "mongodb://atlas-00.example.mongodb.net:27017,atlas-01.example.mongodb.net:27017/chatrealtime_test",
    databaseName: "chatrealtime_test",
  });

  const srvTarget = parseMongoTarget(
    "mongodb+srv://test-user:p%40ss@cluster.example.mongodb.net/chatrealtime_test?retryWrites=true"
  );

  assert.deepEqual(srvTarget, {
    target: "mongodb+srv://cluster.example.mongodb.net/chatrealtime_test",
    databaseName: "chatrealtime_test",
  });
});

test("message counter update resets sender, increments recipients, and advances the version", () => {
  const senderId = new mongoose.Types.ObjectId();
  const recipientA = new mongoose.Types.ObjectId();
  const recipientB = new mongoose.Types.ObjectId();

  const update = buildConversationCounterUpdate(
    [senderId, recipientA, recipientB].map((userId) => ({ userId })),
    senderId
  );

  assert.deepEqual(update.$set, {
    seenBy: [],
    [`unreadCounts.${senderId}`]: 0,
  });
  assert.deepEqual(update.$inc, {
    __v: 1,
    [`unreadCounts.${recipientA}`]: 1,
    [`unreadCounts.${recipientB}`]: 1,
  });
});

test("latest-message filter breaks timestamp ties with the message id", () => {
  const conversationId = new mongoose.Types.ObjectId();
  const messageId = new mongoose.Types.ObjectId();
  const createdAt = new Date("2026-12-03T10:00:00.000Z");

  const filter = buildNewestMessageFilter(conversationId, {
    _id: messageId,
    createdAt,
  });

  const tiedTimestampBranch = filter.$or.find(
    (branch) => branch.lastMessageAt === createdAt
  );

  assert.ok(tiedTimestampBranch);
  assert.deepEqual(tiedTimestampBranch.$or[1], {
    "lastMessage._id": { $lt: messageId.toString() },
  });
});

databaseTest("two simultaneous group messages preserve both unread increments", async (t) => {
  const { conversation, participantIds } = await createGroupFixture(t);
  const [senderId, recipientId] = participantIds;

  await Promise.all([
    sendGroupMessage(conversation._id, senderId, "concurrent message A"),
    sendGroupMessage(conversation._id, senderId, "concurrent message B"),
  ]);

  const updated = await Conversation.findById(conversation._id);
  const messages = await Message.find({ conversationId: conversation._id })
    .sort({ createdAt: -1, _id: -1 });

  assert.equal(messages.length, 2);
  assert.equal(updated.unreadCounts.get(senderId.toString()), 0);
  assert.equal(updated.unreadCounts.get(recipientId.toString()), 2);
  assert.equal(updated.lastMessage._id, messages[0]._id.toString());
});

databaseTest("ten simultaneous group messages preserve all unread increments and the newest preview", async (t) => {
  const { conversation, participantIds } = await createGroupFixture(t);
  const [senderId, recipientA, recipientB] = participantIds;

  await Promise.all(
    Array.from({ length: 10 }, (_, index) =>
      sendGroupMessage(conversation._id, senderId, `parallel message ${index}`)
    )
  );

  const updated = await Conversation.findById(conversation._id);
  const messageCount = await Message.countDocuments({
    conversationId: conversation._id,
  });
  const newest = await Message.findOne({
    conversationId: conversation._id,
  }).sort({ createdAt: -1, _id: -1 });

  assert.equal(messageCount, 10);
  assert.equal(updated.unreadCounts.get(senderId.toString()), 0);
  assert.equal(updated.unreadCounts.get(recipientA.toString()), 10);
  assert.equal(updated.unreadCounts.get(recipientB.toString()), 10);
  assert.equal(updated.lastMessage._id, newest._id.toString());
  assert.equal(updated.__v, 10);
});

databaseTest("direct conversation creation and its first message commit together", async (t) => {
  const senderId = new mongoose.Types.ObjectId();
  const recipientId = new mongoose.Types.ObjectId();

  const result = await persistMessageTransaction({
    conversationType: "direct",
    senderId,
    recipientId,
    content: "first direct message",
  });

  t.after(async () => {
    await Message.deleteMany({ conversationId: result.conversation._id });
    await Conversation.deleteOne({ _id: result.conversation._id });
  });

  const storedConversation = await Conversation.findById(
    result.conversation._id
  );

  assert.ok(storedConversation);
  assert.equal(storedConversation.participants.length, 2);
  assert.equal(
    storedConversation.unreadCounts.get(recipientId.toString()),
    1
  );
  assert.equal(storedConversation.unreadCounts.get(senderId.toString()), 0);
  assert.equal(
    result.message.conversationId.toString(),
    storedConversation._id.toString()
  );
});

databaseTest("direct image-only and text-plus-image messages persist imgUrl in the message and preview", async (t) => {
  const senderId = new mongoose.Types.ObjectId();
  const recipientId = new mongoose.Types.ObjectId();
  const imgUrl = "https://res.cloudinary.com/demo/image/upload/chat/direct.jpg";
  const imageOnly = await persistMessageTransaction({ conversationType: "direct", senderId, recipientId, imgUrl });
  const textAndImage = await persistMessageTransaction({
    conversationType: "direct", conversationId: imageOnly.conversation._id,
    senderId, recipientId, content: "Caption", imgUrl,
  });
  t.after(async () => {
    await Message.deleteMany({ conversationId: imageOnly.conversation._id });
    await Conversation.deleteOne({ _id: imageOnly.conversation._id });
  });
  assert.equal(imageOnly.message.imgUrl, imgUrl);
  assert.equal(textAndImage.message.content, "Caption");
  assert.equal(textAndImage.message.imgUrl, imgUrl);
  assert.equal(textAndImage.conversation.lastMessage.imgUrl, imgUrl);
});

databaseTest("group image-only and text-plus-image messages persist imgUrl in the message and preview", async (t) => {
  const { conversation, participantIds } = await createGroupFixture(t);
  const [senderId] = participantIds;
  const imgUrl = "https://res.cloudinary.com/demo/image/upload/chat/group.jpg";
  const imageOnly = await sendGroupMessage(conversation._id, senderId, undefined, imgUrl);
  const textAndImage = await sendGroupMessage(conversation._id, senderId, "Caption", imgUrl);
  assert.equal(imageOnly.message.imgUrl, imgUrl);
  assert.equal(textAndImage.message.content, "Caption");
  assert.equal(textAndImage.message.imgUrl, imgUrl);
  assert.equal(textAndImage.conversation.lastMessage.imgUrl, imgUrl);
});

databaseTest("a failed transaction rolls back a message inserted earlier in that transaction", async (t) => {
  const { conversation, participantIds } = await createGroupFixture(t);
  const messageId = new mongoose.Types.ObjectId();
  const session = await mongoose.startSession();

  try {
    await assert.rejects(
      session.withTransaction(async () => {
        await Message.create(
          [
            {
              _id: messageId,
              conversationId: conversation._id,
              senderId: participantIds[0],
              content: "must be rolled back",
            },
          ],
          { session }
        );

        throw new Error("force transaction rollback for regression test");
      })
    );
  } finally {
    await session.endSession();
  }

  assert.equal(await Message.exists({ _id: messageId }), null);
});

databaseTest("mark-as-seen rejects a stale version even when a later-arriving message is not the preview", async (t) => {
  const { conversation, participantIds } = await createGroupFixture(t);
  const [previousSenderId, readerId, incomingSenderId] = participantIds;
  const futureMessageId = new mongoose.Types.ObjectId();
  const futureCreatedAt = new Date(Date.now() + 60000);

  await Message.create({
    _id: futureMessageId,
    conversationId: conversation._id,
    senderId: previousSenderId,
    content: "existing preview",
    createdAt: futureCreatedAt,
    updatedAt: futureCreatedAt,
  });

  await Conversation.updateOne(
    { _id: conversation._id },
    {
      $set: {
        lastMessageAt: futureCreatedAt,
        lastMessage: {
          _id: futureMessageId.toString(),
          content: "existing preview",
          senderId: previousSenderId,
          createdAt: futureCreatedAt,
        },
      },
    }
  );

  const staleSnapshot = await Conversation.findById(conversation._id).lean();

  await sendGroupMessage(
    conversation._id,
    incomingSenderId,
    "message arrives after the stale read"
  );

  const current = await Conversation.findById(conversation._id);
  const markResult = await markConversationAsSeenIfUnchanged(
    conversation._id,
    readerId.toString(),
    staleSnapshot.lastMessage,
    staleSnapshot.__v ?? 0
  );

  assert.equal(current.lastMessage._id, futureMessageId.toString());
  assert.equal(current.unreadCounts.get(readerId.toString()), 1);
  assert.equal(current.__v, (staleSnapshot.__v ?? 0) + 1);
  assert.equal(markResult, null);
});
