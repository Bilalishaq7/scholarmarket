import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { describe, test, beforeEach, afterEach } from "node:test";
import { pathToFileURL } from "node:url";
import path from "node:path";

import { checkRateLimit, resetRateLimits } from "../../src/lib/api/rateLimit.js";
import {
  SWEEP_INTERVAL_MS,
  getSlidingWindowSize,
  resetSlidingWindows,
  slidingWindowRateLimit,
  sweepExpiredWindows,
} from "../../src/lib/rateLimit.js";

test("checkRateLimit blocks after the configured request limit", () => {
  resetRateLimits();

  assert.equal(checkRateLimit("profile:local", { limit: 2, now: 1000 }).allowed, true);
  assert.equal(checkRateLimit("profile:local", { limit: 2, now: 1001 }).allowed, true);

  const blocked = checkRateLimit("profile:local", { limit: 2, now: 1002 });
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.retryAfter, 60);
});

describe("slidingWindowRateLimit stale key eviction", () => {
  beforeEach(() => {
    resetSlidingWindows();
  });

  afterEach(() => {
    resetSlidingWindows();
  });

  test("enforces per-key limits within the sliding window", () => {
    const first = slidingWindowRateLimit("auth:1.2.3.4", { limit: 2, windowMs: 10_000, now: 1_000 });
    const second = slidingWindowRateLimit("auth:1.2.3.4", { limit: 2, windowMs: 10_000, now: 2_000 });
    const third = slidingWindowRateLimit("auth:1.2.3.4", { limit: 2, windowMs: 10_000, now: 3_000 });

    assert.equal(first.allowed, true);
    assert.equal(first.remaining, 1);
    assert.equal(second.allowed, true);
    assert.equal(second.remaining, 0);
    assert.equal(third.allowed, false);
    assert.equal(third.retryAfter, 8);
    assert.equal(getSlidingWindowSize(), 1);
  });

  test("returns map size to zero after all windows expire using injectable now", () => {
    slidingWindowRateLimit("marketplace:10.0.0.1", { limit: 10, windowMs: 10_000, now: 1_000 });
    slidingWindowRateLimit("auth:10.0.0.2", { limit: 10, windowMs: 20_000, now: 5_000 });
    slidingWindowRateLimit("upload:10.0.0.3", { limit: 5, windowMs: 60_000, now: 10_000 });

    assert.equal(getSlidingWindowSize(), 3);

    // After first window expires, only key 1 is evicted
    assert.equal(sweepExpiredWindows(11_000), 1);
    assert.equal(getSlidingWindowSize(), 2);

    // After second window expires, key 2 is evicted
    assert.equal(sweepExpiredWindows(25_000), 1);
    assert.equal(getSlidingWindowSize(), 1);

    // After third window expires, map size returns to zero
    assert.equal(sweepExpiredWindows(70_000), 1);
    assert.equal(getSlidingWindowSize(), 0);
  });

  test("evicts stale keys opportunistically when now advances past sweep interval", () => {
    slidingWindowRateLimit("ip:1", { limit: 5, windowMs: 10_000, now: 1_000 });
    slidingWindowRateLimit("ip:2", { limit: 5, windowMs: 10_000, now: 2_000 });
    assert.equal(getSlidingWindowSize(), 2);

    // A later request for a brand new key sweeps expired keys automatically
    slidingWindowRateLimit("ip:3", {
      limit: 5,
      windowMs: 10_000,
      now: 1_000 + SWEEP_INTERVAL_MS,
    });
    assert.equal(getSlidingWindowSize(), 1);

    // Once the final window expires, sweep brings map size back to zero
    sweepExpiredWindows(1_000 + SWEEP_INTERVAL_MS + 10_000);
    assert.equal(getSlidingWindowSize(), 0);
  });

  test("deletes a key immediately when its pruned window is empty on a zero-limit check", () => {
    slidingWindowRateLimit("ip:stale", { limit: 2, windowMs: 1_000, now: 1_000 });
    assert.equal(getSlidingWindowSize(), 1);

    const result = slidingWindowRateLimit("ip:stale", { limit: 0, windowMs: 1_000, now: 5_000 });
    assert.equal(result.allowed, false);
    assert.equal(getSlidingWindowSize(), 0);
  });

  test("sweep timer is unref'd and does not keep the Node process alive", () => {
    const rateLimitUrl = pathToFileURL(path.resolve("src/lib/rateLimit.js")).href;
    const output = execFileSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `import { slidingWindowRateLimit, getSlidingWindowSize } from ${JSON.stringify(rateLimitUrl)};
         slidingWindowRateLimit("proc:test", { limit: 5, windowMs: 60000 });
         process.stdout.write(String(getSlidingWindowSize()));`,
      ],
      { encoding: "utf8", timeout: 5_000 }
    );

    assert.equal(output, "1");
  });
});
