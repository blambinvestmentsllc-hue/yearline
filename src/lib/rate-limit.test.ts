import assert from "node:assert/strict";
import test from "node:test";
import { takeToken } from "./rate-limit";

test("a viewer runs out of tokens inside the window", () => {
  const key = `test:${Date.now()}`;
  assert.equal(takeToken(key, 2, 60_000).ok, true);
  assert.equal(takeToken(key, 2, 60_000).ok, true);
  const blocked = takeToken(key, 2, 60_000);
  assert.equal(blocked.ok, false);
  if (!blocked.ok) assert.ok(blocked.retryAfter >= 1);
});
