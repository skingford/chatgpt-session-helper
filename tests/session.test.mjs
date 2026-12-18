import assert from "node:assert/strict";
import test from "node:test";
import {
  SESSION_COOKIE_NAME,
  isSessionCookieName,
  joinSessionCookies,
  parseSessionInput,
  splitSessionToken,
} from "../extension/lib/session.js";

test("splitSessionToken keeps short tokens in a single cookie and chunks >3800 byte tokens", () => {
  const shortToken = "a".repeat(1200);
  const single = splitSessionToken(shortToken);
  assert.equal(single.length, 1);
  assert.equal(single[0].name, SESSION_COOKIE_NAME);
  assert.equal(single[0].value, shortToken);

  const longToken = "x".repeat(4364);
  const chunks = splitSessionToken(longToken);
  assert.equal(chunks.length, 2);
  assert.equal(chunks[0].name, `${SESSION_COOKIE_NAME}.0`);
  assert.equal(chunks[1].name, `${SESSION_COOKIE_NAME}.1`);
  assert.equal(joinSessionCookies(chunks), longToken);
});

test("joinSessionCookies sorts chunked cookies numerically and deduplicates domain vs host cookies", () => {
  const cookies = [
    { name: `${SESSION_COOKIE_NAME}.2`, value: "C", domain: ".chatgpt.com" },
    { name: "other", value: "ignored" },
    { name: `${SESSION_COOKIE_NAME}.0`, value: "OLD_A", domain: ".chatgpt.com", hostOnly: false },
    { name: `${SESSION_COOKIE_NAME}.0`, value: "A", domain: "chatgpt.com", hostOnly: true },
    { name: `${SESSION_COOKIE_NAME}.1`, value: "B", domain: "chatgpt.com", hostOnly: true },
  ];
  assert.equal(joinSessionCookies(cookies), "ABC");
  assert.equal(isSessionCookieName(SESSION_COOKIE_NAME), true);
  assert.equal(isSessionCookieName(`${SESSION_COOKIE_NAME}.10`), true);
  assert.equal(isSessionCookieName(`${SESSION_COOKIE_NAME}.abc`), false);
});

test("parseSessionInput parses full session JSON with statsigContext.deviceId", () => {
  const payload = JSON.stringify({
    accessToken: "eyJhbGciOiJSUzI1NiJ9.stub.sig",
    sessionToken: "s".repeat(4364),
    expires: "2027-03-18T07:06:12.601Z",
    user: { email: "tester@example.com" },
    account: { id: "acct-1", planType: "free" },
    statsigContext: { deviceId: "dev-123456" },
  });
  const parsed = parseSessionInput(payload);
  assert.equal(parsed.source, "session_json");
  assert.equal(parsed.email, "tester@example.com");
  assert.equal(parsed.planType, "free");
  assert.equal(parsed.deviceId, "dev-123456");
  assert.equal(parsed.sessionToken.length, 4364);
});

test("parseSessionInput parses Cookie-Editor array and raw sessionToken", () => {
  const fromCookies = parseSessionInput(
    JSON.stringify([
      { name: `${SESSION_COOKIE_NAME}.0`, value: "part0_" },
      { name: `${SESSION_COOKIE_NAME}.1`, value: "part1" },
      { name: "oai-did", value: "did-999" },
    ]),
  );
  assert.equal(fromCookies.source, "cookies");
  assert.equal(fromCookies.sessionToken, "part0_part1");
  assert.equal(fromCookies.deviceId, "did-999");

  const raw = parseSessionInput("raw_session_token_value_1234567890");
  assert.equal(raw.source, "raw_token");
  assert.equal(raw.sessionToken, "raw_session_token_value_1234567890");
});

test("parseSessionInput rejects accessToken-only JSON with a clear explanation", () => {
  assert.throws(
    () => parseSessionInput(JSON.stringify({ accessToken: "eyJhbGciOiJSUzI1NiJ9.stub.sig" })),
    /缺少 sessionToken/,
  );
});
