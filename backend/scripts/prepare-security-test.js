import "dotenv/config";
import mongoose from "mongoose";
import bcrypt from "bcrypt";
import readline from "node:readline";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import User from "../src/models/User.js";

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const baseUrl = (process.env.SECURITY_TEST_BASE_URL || `http://localhost:${process.env.PORT || 5001}`).replace(/\/$/, "");
const mongoUri = process.env.MONGODB_CONNECTIONSTRING || process.env.MONGODB_URI;

function fail(message) {
  console.error(`\n[Security test setup] ${message}`);
  process.exitCode = 1;
}

function databaseTargetFromUri(uri) {
  try {
    // Phân tích MongoDB URI trực tiếp để hỗ trợ replica set có nhiều host.
    // Chỉ giữ hostname; tuyệt đối không log username/password hoặc URI đầy đủ.
    const match = uri.match(/^mongodb(?:\+srv)?:\/\/([^/?#]+)(?:\/([^?#]*))?/i);
    if (!match) throw new Error("MongoDB URI không đúng scheme.");
    const authority = match[1];
    const hostList = authority.slice(authority.lastIndexOf("@") + 1);
    const hostnames = hostList.split(",").map((entry) => {
      const host = entry.startsWith("[") ? entry.slice(1, entry.indexOf("]")) : entry.split(":")[0];
      return host.toLowerCase();
    }).filter(Boolean);
    const databaseName = decodeURIComponent((match[2] || "").split("/")[0] || "");
    if (!hostnames.length) throw new Error("MongoDB URI không có hostname.");
    return { databaseName, hostnames, hostname: hostnames[0] };
  } catch {
    throw new Error("Không đọc được địa chỉ database từ MongoDB URI trong .env. Hãy kiểm tra scheme mongodb:// hoặc mongodb+srv://.");
  }
}

function readHidden(promptText) {
  return new Promise((resolve, reject) => {
    if (!process.stdin.isTTY || typeof process.stdin.setRawMode !== "function") {
      reject(new Error("Cần chạy trong terminal tương tác để nhập mật khẩu ẩn."));
      return;
    }

    const stdin = process.stdin;
    const stdout = process.stdout;
    let value = "";
    stdout.write(promptText);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");

    const cleanup = () => {
      stdin.removeListener("data", onData);
      stdin.setRawMode(false);
      stdin.pause();
      stdout.write("\n");
    };

    const onData = (chunk) => {
      for (const char of chunk) {
        if (char === "\u0003") {
          cleanup();
          reject(new Error("Đã hủy nhập mật khẩu."));
          return;
        }
        if (char === "\r" || char === "\n") {
          cleanup();
          resolve(value);
          return;
        }
        if (char === "\u007f" || char === "\b") {
          value = value.slice(0, -1);
          continue;
        }
        if (char >= " ") value += char;
      }
    };

    stdin.on("data", onData);
  });
}

async function apiJson(route, token) {
  const response = await fetch(`${baseUrl}${route}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(`API ${route} trả HTTP ${response.status}. Kiểm tra backend và tài khoản test.`);
  }
  return body;
}

async function signIn(username, password) {
  const response = await fetch(`${baseUrl}/api/auth/signin`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || !body.accessToken) return null;
  return body.accessToken;
}

async function main() {
  const parsedBase = new URL(baseUrl);
  if (!["localhost", "127.0.0.1", "::1"].includes(parsedBase.hostname)) {
    throw new Error("Chỉ cho phép chạy Security tests với backend localhost/127.0.0.1.");
  }
  if (!mongoUri) throw new Error("Thiếu MONGODB_CONNECTIONSTRING hoặc MONGODB_URI trong backend/.env.");

  const { databaseName: dbName, hostnames: mongoHosts } = databaseTargetFromUri(mongoUri);
  const localMongo = mongoHosts.every((host) => ["localhost", "127.0.0.1", "::1"].includes(host));
  const namedTestDatabase = /(local|dev|test)/i.test(dbName) && !/(prod|production)/i.test(dbName);
  // Chỉ cho phép Atlas database ChatRealTime sau khi người dùng xác nhận
  // đây là database test chuyên dụng; không mở quyền cho Atlas database bất kỳ.
  const confirmedAtlasTestDatabase =
    dbName === "ChatRealTime" && mongoHosts.every((host) => host.endsWith(".mongodb.net"));
  if (!localMongo && !namedTestDatabase && !confirmedAtlasTestDatabase) {
    throw new Error(`MongoDB host "${mongoHosts[0]}" với database "${dbName || "(chưa đặt tên)"}" chưa được nhận diện là môi trường local/dev/test hoặc Atlas test đã xác nhận. Hãy dùng database test riêng trước khi chạy.`);
  }

  let password = await readHidden("Nhập mật khẩu chung của tài khoản test: ");
  if (!password) throw new Error("Mật khẩu không được để trống.");

  let childCode = 1;
  try {
    await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 8000 });
    const records = await User.find({}, "_id username hashedPassword").lean();
    const matchingUsers = [];

    for (const user of records) {
      if (user.username && user.hashedPassword && await bcrypt.compare(password, user.hashedPassword)) {
        matchingUsers.push({ id: String(user._id), username: user.username });
      }
    }

    if (matchingUsers.length < 3) {
      throw new Error(`Chỉ tìm thấy ${matchingUsers.length} tài khoản khớp mật khẩu; cần ít nhất 3 tài khoản test để phân vai và kiểm tra direct conversation.`);
    }

    console.log(`Đã tìm thấy ${matchingUsers.length} tài khoản dùng mật khẩu này. Đang đăng nhập qua API local...`);
    const accounts = [];
    for (const user of matchingUsers) {
      const token = await signIn(user.username, password);
      if (token) accounts.push({ ...user, token });
    }
    password = "";
    if (accounts.length < 3) {
      throw new Error(`Chỉ đăng nhập được ${accounts.length} tài khoản. Kiểm tra tài khoản test có bị khóa hoặc mật khẩu có đồng nhất không.`);
    }

    const accountById = new Map(accounts.map((account) => [account.id, account]));
    const conversationSets = new Map();
    for (const account of accounts) {
      const body = await apiJson("/api/conversations", account.token);
      conversationSets.set(account.id, Array.isArray(body.conversations) ? body.conversations : []);
    }

    let groupFixture = null;
    for (const member of accounts) {
      const groups = (conversationSets.get(member.id) || []).filter((conversation) => conversation.type === "group");
      for (const conversation of groups) {
        const participantIds = (conversation.participants || []).map((participant) => String(participant._id || participant.userId?._id || participant.userId || ""));
        const outsider = accounts.find((candidate) => candidate.id !== member.id && !participantIds.includes(candidate.id));
        if (outsider) {
          groupFixture = { member, outsider, conversationId: String(conversation._id) };
          break;
        }
      }
      if (groupFixture) break;
    }
    if (!groupFixture) {
      throw new Error("Không tìm thấy group có Member và một tài khoản test khác thực sự không tham gia. Hãy tạo/chọn group test phù hợp.");
    }

    let directFixture = null;
    for (const sender of accounts) {
      const directs = (conversationSets.get(sender.id) || []).filter((conversation) => conversation.type === "direct");
      for (const conversation of directs) {
        const ids = (conversation.participants || []).map((participant) => String(participant._id || participant.userId?._id || participant.userId || ""));
        const recipientId = ids.find((id) => id !== sender.id && accountById.has(id));
        if (!recipientId) continue;
        const foreign = accounts
          .flatMap((account) => conversationSets.get(account.id) || [])
          .find((candidate) => {
            if (candidate.type !== "direct" || String(candidate._id) === String(conversation._id)) return false;
            const foreignIds = (candidate.participants || []).map((participant) => String(participant._id || participant.userId?._id || participant.userId || ""));
            return !foreignIds.includes(sender.id);
          });
        if (foreign) {
          directFixture = {
            sender,
            recipientId,
            validConversationId: String(conversation._id),
            foreignConversationId: String(foreign._id),
          };
          break;
        }
      }
      if (directFixture) break;
    }

    const env = {
      ...process.env,
      SECURITY_TEST_BASE_URL: baseUrl,
      SECURITY_TEST_MEMBER_TOKEN: groupFixture.member.token,
      SECURITY_TEST_OUTSIDER_TOKEN: groupFixture.outsider.token,
      SECURITY_TEST_CONVERSATION_ID: groupFixture.conversationId,
    };

    if (directFixture) {
      env.SECURITY_TEST_DIRECT_SENDER_TOKEN = directFixture.sender.token;
      env.SECURITY_TEST_DIRECT_RECIPIENT_ID = directFixture.recipientId;
      env.SECURITY_TEST_VALID_DIRECT_CONVERSATION_ID = directFixture.validConversationId;
      env.SECURITY_TEST_FOREIGN_DIRECT_CONVERSATION_ID = directFixture.foreignConversationId;
    } else {
      console.log("Không tìm thấy đủ dữ liệu direct-message; các test direct tương ứng sẽ SKIP.");
      delete env.SECURITY_TEST_DIRECT_SENDER_TOKEN;
      delete env.SECURITY_TEST_DIRECT_RECIPIENT_ID;
      delete env.SECURITY_TEST_VALID_DIRECT_CONVERSATION_ID;
      delete env.SECURITY_TEST_FOREIGN_DIRECT_CONVERSATION_ID;
    }

    console.log("Đã chuẩn bị fixture: group Member/Outsider hợp lệ" + (directFixture ? " và direct-message." : "."));
    console.log("Chạy riêng Security tests (không chạy test:all)...");
    await mongoose.disconnect();

    // Gọi trực tiếp Node thay vì spawn npm.cmd: Windows không spawn .cmd
    // trực tiếp nếu không bật shell, dễ phát sinh lỗi EINVAL.
    const securityTestFiles = [
      "tests/security/conversation-authorization.test.js",
      "tests/security/socket-room-authorization.test.js",
      "tests/security/friendship-authorization.test.js",
    ];
    const child = spawn(process.execPath, ["--test", ...securityTestFiles], {
      cwd: backendDir,
      env,
      stdio: "inherit",
      windowsHide: true,
    });
    childCode = await new Promise((resolve, reject) => {
      child.once("error", reject);
      child.once("exit", (code, signal) => resolve(code ?? (signal ? 1 : 0)));
    });
  } finally {
    password = "";
    await mongoose.disconnect().catch(() => {});
  }

  process.exitCode = childCode;
}

main().catch((error) => {
  fail(error.message);
});
