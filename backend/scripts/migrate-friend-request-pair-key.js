import dotenv from "dotenv";
import mongoose from "mongoose";

dotenv.config();

const mongoUri =
  process.env.MONGODB_CONNECTIONSTRING || process.env.MONGODB_URI;

const pairKeyFor = (from, to) =>
  [String(from), String(to)].sort().join(":");

const main = async () => {
  if (!mongoUri) {
    throw new Error("Thiếu MONGODB_CONNECTIONSTRING hoặc MONGODB_URI trong .env");
  }

  await mongoose.connect(mongoUri);

  const collection = mongoose.connection.collection("friendrequests");
  const requests = await collection
    .find({}, { projection: { _id: 1, from: 1, to: 1 } })
    .toArray();

  const groups = new Map();
  for (const request of requests) {
    const pairKey = pairKeyFor(request.from, request.to);
    const ids = groups.get(pairKey) ?? [];
    ids.push(String(request._id));
    groups.set(pairKey, ids);
  }

  const duplicates = [...groups.entries()].filter(([, ids]) => ids.length > 1);

  if (duplicates.length > 0) {
    console.error(
      "Migration bị dừng: phát hiện các cặp FriendRequest trùng chiều hoặc ngược chiều."
    );
    console.error(
      JSON.stringify(
        duplicates.map(([pairKey, ids]) => ({ pairKey, requestIds: ids })),
        null,
        2
      )
    );
    console.error(
      "Không có dữ liệu nào bị xóa hoặc cập nhật. Hãy xử lý thủ công các cặp trên rồi chạy lại."
    );
    process.exitCode = 1;
    return;
  }

  if (requests.length > 0) {
    const operations = requests.map((request) => ({
      updateOne: {
        filter: { _id: request._id },
        update: { $set: { pairKey: pairKeyFor(request.from, request.to) } },
      },
    }));

    for (let offset = 0; offset < operations.length; offset += 500) {
      await collection.bulkWrite(operations.slice(offset, offset + 500), {
        ordered: true,
      });
    }
  }

  await collection.createIndex(
    { pairKey: 1 },
    {
      unique: true,
      name: "friendrequest_pair_unique",
      partialFilterExpression: { pairKey: { $type: "string" } },
    }
  );

  console.log(
    `Migration hoàn tất: đã chuẩn hóa ${requests.length} FriendRequest và xác nhận unique index friendrequest_pair_unique.`
  );
};

try {
  await main();
} catch (error) {
  console.error("Migration FriendRequest thất bại:", error);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
