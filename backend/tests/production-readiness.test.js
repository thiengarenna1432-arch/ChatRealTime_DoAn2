import test from "node:test";
import assert from "node:assert/strict";
import {
  createCorsOriginCallback,
  getAllowedOrigins,
} from "../src/config/cors.js";
import { getHealthResponse } from "../src/utils/healthCheck.js";

test("CORS allowlist includes configured frontend and local development origins", () => {
  assert.deepEqual(getAllowedOrigins("https://chat.example.com"), [
    "https://chat.example.com",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
  ]);
});

test("CORS callback allows requests without Origin and exact allowlisted origins", () => {
  const callback = createCorsOriginCallback(["https://chat.example.com"]);
  const allowed = [];

  callback(undefined, (error, value) => allowed.push({ error, value }));
  callback("https://chat.example.com", (error, value) =>
    allowed.push({ error, value })
  );

  assert.deepEqual(allowed, [
    { error: null, value: true },
    { error: null, value: true },
  ]);
});

test("CORS callback rejects origins that are not exactly allowlisted", () => {
  const callback = createCorsOriginCallback(["https://chat.example.com"]);
  let result;

  callback("https://evil.example", (error, value) => {
    result = { error, value };
  });

  assert.equal(result.error.message, "Không được phép truy cập CORS");
  assert.equal(result.value, undefined);
});

test("health response is ready only when MongoDB is connected", () => {
  assert.deepEqual(getHealthResponse(true), {
    statusCode: 200,
    body: { status: "ok", database: "connected" },
  });
  assert.deepEqual(getHealthResponse(false), {
    statusCode: 503,
    body: { status: "unavailable", database: "disconnected" },
  });
});
