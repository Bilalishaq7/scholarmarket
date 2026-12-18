/**
 * Outbound webhook delivery tests (sender.js and discord.js).
 *
 * MSW intercepts every request; onUnhandledRequest "error" fails the test if a
 * request is not matched, so nothing leaves the process. Timing uses per-test
 * node:test fake timers (t.mock.timers), so one test can never advance the
 * clock of another.
 *
 * Contract since #149 (a4555e0): sendWebhookWithRetry is an alias for
 * sendSignedWebhook. It signs the body with WEBHOOK_SIGNING_SECRET, makes one
 * HTTP attempt and throws on any non-2xx response or timeout. Retries, backoff
 * and dead-lettering belong to the outbox (src/lib/backend/outbox.js). The
 * signing algorithm itself is covered in webhook-signing.test.mjs.
 */
import assert from "node:assert/strict";
import { describe, it, before, after, beforeEach, afterEach } from "node:test";
import { register } from "node:module";
try {
  register("../../test/alias-loader.mjs", import.meta.url);
} catch {}

import { setupServer } from "msw/node";
import { http, HttpResponse } from "msw";

// Keep the logger quiet so the test output stays readable.
process.env.LOG_LEVEL = "silent";
process.env.MONGODB_URI ??= "mongodb://127.0.0.1:1/unused";

const { sendWebhookWithRetry } = await import("../../src/lib/webhooks/sender.js");
const { SIGNATURE_HEADER, TIMESTAMP_HEADER, verifyWebhookSignature } = await import(
  "../../src/lib/webhooks/signing.js"
);
const { sendDiscordWebhook, createStatsEmbed } = await import("../../src/lib/webhooks/discord.js");

const SENDER_URL = "https://hooks.example.test/webhook";
const DISCORD_URL = "https://discord.example.test/api/webhooks/1/token";
const SECRET = "webhooks-test-secret";

const server = setupServer();

before(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => server.resetHandlers());
after(() => server.close());

// Every test runs with a known signing secret; the value from the caller's
// environment (set, empty or unset) is restored afterwards.
let savedSecret;
beforeEach(() => {
  savedSecret = process.env.WEBHOOK_SIGNING_SECRET;
  process.env.WEBHOOK_SIGNING_SECRET = SECRET;
});
afterEach(() => {
  if (savedSecret === undefined) delete process.env.WEBHOOK_SIGNING_SECRET;
  else process.env.WEBHOOK_SIGNING_SECRET = savedSecret;
});

const flush = async () => {
  for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r));
};

// Attaches both handlers at once, so a rejection is never "unhandled". An
// unhandled rejection makes node:test fail the running test and start the next
// one while the first test's body keeps running.
const settle = (promise) =>
  promise.then(
    (value) => ({ status: "fulfilled", value }),
    (error) => ({ status: "rejected", error })
  );

// Registers a handler that answers with the given statuses in order (last repeats).
function respondWith(url, statuses) {
  const calls = [];
  server.use(
    http.post(url, async ({ request }) => {
      calls.push({
        headers: Object.fromEntries(request.headers),
        body: await request.text(),
      });
      const status = statuses[Math.min(calls.length - 1, statuses.length - 1)];
      return new HttpResponse(null, { status });
    })
  );
  return calls;
}

// Registers a handler that never answers until the request is aborted.
function hang(url) {
  const calls = [];
  calls.aborted = 0;
  server.use(
    http.post(url, ({ request }) => {
      calls.push(request.url);
      return new Promise((_, reject) => {
        request.signal.addEventListener("abort", () => {
          calls.aborted += 1;
          reject(new DOMException("aborted", "AbortError"));
        });
      });
    })
  );
  return calls;
}

describe("webhook payload and headers", () => {
  it("sendWebhookWithRetry posts the JSON payload once with a valid signature and timestamp", async () => {
    const calls = respondWith(SENDER_URL, [200]);
    const payload = { event: "purchase", amount: 12.5, nested: { id: "m1" } };
    const sentFrom = Date.now();
    assert.equal(await sendWebhookWithRetry(SENDER_URL, payload), true);
    const sentTo = Date.now();

    assert.equal(calls.length, 1);
    const { headers, body } = calls[0];
    assert.deepEqual(JSON.parse(body), payload);
    assert.match(headers["content-type"], /^application\/json/);
    assert.equal(headers["user-agent"], "ScholarMarket-Webhook-Sender/2.0");

    const timestamp = headers[TIMESTAMP_HEADER];
    const signature = headers[SIGNATURE_HEADER];
    assert.match(timestamp, /^\d+$/);
    assert.ok(
      Number(timestamp) >= sentFrom && Number(timestamp) <= sentTo,
      "timestamp header is the send time in milliseconds"
    );
    assert.match(signature, /^sha256=[0-9a-f]{64}$/);
    // The signature must match the exact bytes on the wire, signed with the
    // secret from the environment, and be fresh by the receiver's clock.
    assert.equal(verifyWebhookSignature({ secret: SECRET, timestamp, body, signature }), true);
  });

  it("sendDiscordWebhook posts the JSON payload with a JSON content type", async () => {
    const calls = respondWith(DISCORD_URL, [204]);
    const payload = createStatsEmbed({ volume: 1, totalSales: 2, signups: 3, activeMaterials: 4 });
    assert.equal(await sendDiscordWebhook(DISCORD_URL, payload), true);
    assert.equal(calls.length, 1);
    assert.deepEqual(JSON.parse(calls[0].body), payload);
    assert.match(calls[0].headers["content-type"], /^application\/json/);
  });
});

describe("sendWebhookWithRetry delivery contract", () => {
  for (const [label, value] of [
    ["unset", undefined],
    ["empty", ""],
  ]) {
    it(`fails closed when WEBHOOK_SIGNING_SECRET is ${label}: rejects and sends nothing`, async () => {
      if (value === undefined) delete process.env.WEBHOOK_SIGNING_SECRET;
      else process.env.WEBHOOK_SIGNING_SECRET = value;
      const calls = respondWith(SENDER_URL, [200]);
      await assert.rejects(
        sendWebhookWithRetry(SENDER_URL, { a: 1 }),
        /WEBHOOK_SIGNING_SECRET is not configured; refusing to send unsigned webhook/
      );
      assert.equal(calls.length, 0);
    });
  }

  // 5xx, 408, 429 and other 4xx are all handled the same way here: one attempt,
  // then a thrown error. The old `retries` argument is ignored. The outbox then
  // reschedules every failure alike; it has no 4xx short-circuit.
  for (const status of [500, 408, 429, 400, 401, 404]) {
    it(`makes exactly one attempt on ${status} and rejects, even when passed retries = 3`, async (t) => {
      const calls = respondWith(SENDER_URL, [status, 200]);
      t.mock.timers.enable({ apis: ["setTimeout"] });
      const outcome = settle(sendWebhookWithRetry(SENDER_URL, { a: 1 }, 3));
      await flush();
      // Far past the old 1 s / 2 s / 4 s backoff: a hidden retry would show here.
      t.mock.timers.tick(60_000);
      await flush();
      const { status: state, error } = await outcome;
      assert.equal(state, "rejected");
      assert.match(error.message, new RegExp(`^Webhook responded ${status}\\b`));
      assert.equal(calls.length, 1);
    });
  }

  it("aborts a hanging request after 5 s and rejects without a second attempt", async (t) => {
    const calls = hang(SENDER_URL);
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const outcome = settle(sendWebhookWithRetry(SENDER_URL, { a: 1 }));
    await flush();
    assert.equal(calls.length, 1);
    t.mock.timers.tick(4999);
    await flush();
    assert.equal(calls.aborted, 0, "not aborted before the timeout");
    t.mock.timers.tick(1);
    await flush();
    assert.equal(calls.aborted, 1, "aborted at the timeout");
    const { status, error } = await outcome;
    assert.equal(status, "rejected");
    assert.equal(error.message, `Webhook timed out after 5000ms for ${SENDER_URL}`);
    t.mock.timers.tick(60_000);
    await flush();
    assert.equal(calls.length, 1, "no retry after the timeout");
  });
});

describe("sendDiscordWebhook retry behaviour", () => {
  const url = DISCORD_URL;
  const timeout = 10000;

  it("retries 500 with 1 s then 2 s backoff and returns true on success", async (t) => {
    const calls = respondWith(url, [500, 500, 200]);
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const result = sendDiscordWebhook(url, { a: 1 });
    await flush();
    assert.equal(calls.length, 1);
    t.mock.timers.tick(999);
    await flush();
    assert.equal(calls.length, 1, "no retry before 1 s");
    t.mock.timers.tick(1);
    await flush();
    assert.equal(calls.length, 2, "second attempt after 1 s");
    t.mock.timers.tick(1999);
    await flush();
    assert.equal(calls.length, 2, "no third attempt before 2 s");
    t.mock.timers.tick(1);
    await flush();
    assert.equal(calls.length, 3, "third attempt after 2 s");
    assert.equal(await result, true);
  });

  it("makes exactly 3 attempts when every response is 500, then returns false", async (t) => {
    const calls = respondWith(url, [500]);
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const result = sendDiscordWebhook(url, { a: 1 });
    await flush();
    t.mock.timers.tick(1000);
    await flush();
    t.mock.timers.tick(2000);
    await flush();
    assert.equal(await result, false);
    assert.equal(calls.length, 3);
  });

  it("aborts a hanging request after the timeout and retries", async (t) => {
    const calls = hang(url);
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const result = sendDiscordWebhook(url, { a: 1 }, 2);
    await flush();
    assert.equal(calls.length, 1);
    t.mock.timers.tick(timeout - 1);
    await flush();
    assert.equal(calls.aborted, 0, "not aborted before the timeout");
    t.mock.timers.tick(1);
    await flush();
    assert.equal(calls.aborted, 1, "aborted at the timeout");
    assert.equal(calls.length, 1, "no retry before the 1 s backoff");
    t.mock.timers.tick(1000);
    await flush();
    assert.equal(calls.length, 2, "retry follows the abort");
    t.mock.timers.tick(timeout);
    await flush();
    assert.equal(await result, false);
    assert.equal(calls.aborted, 2);
    assert.equal(calls.length, 2);
  });

  for (const status of [400, 401, 404]) {
    it(`does not retry ${status}`, async () => {
      const calls = respondWith(url, [status]);
      assert.equal(await sendDiscordWebhook(url, { a: 1 }), false);
      assert.equal(calls.length, 1);
    });
  }

  for (const status of [408, 429]) {
    it(`retries ${status}`, async (t) => {
      const calls = respondWith(url, [status, 200]);
      t.mock.timers.enable({ apis: ["setTimeout"] });
      const result = sendDiscordWebhook(url, { a: 1 });
      await flush();
      t.mock.timers.tick(1000);
      await flush();
      assert.equal(await result, true);
      assert.equal(calls.length, 2);
    });
  }
});

describe("createStatsEmbed", () => {
  it("formats the embed", () => {
    const { embeds } = createStatsEmbed({ volume: 1234.5, totalSales: 7, signups: 3, activeMaterials: 42 });
    assert.equal(embeds.length, 1);
    const e = embeds[0];
    assert.equal(e.color, 0x00bfff);
    assert.equal(new Date(e.timestamp).toISOString(), e.timestamp);
    assert.deepEqual(
      e.fields.map((f) => [f.name, f.value, f.inline]),
      [
        ["Sales Volume (24h)", "$1234.50", true],
        ["Total Sales", "7", true],
        ["New Signups", "3", true],
        ["Active Materials", "42", true],
      ]
    );
  });

  it("defaults missing stats to 0", () => {
    const { embeds } = createStatsEmbed({});
    assert.deepEqual(
      embeds[0].fields.map((f) => f.value),
      ["$0", "0", "0", "0"]
    );
  });

  it("stays within Discord embed limits, even with very large numbers", () => {
    const { embeds } = createStatsEmbed({
      volume: 9.99e15,
      totalSales: Number.MAX_SAFE_INTEGER,
      signups: Number.MAX_SAFE_INTEGER,
      activeMaterials: Number.MAX_SAFE_INTEGER,
    });
    const e = embeds[0];
    assert.ok(embeds.length <= 10);
    assert.ok(e.title.length <= 256);
    assert.ok(e.fields.length <= 25);
    let total = e.title.length + e.footer.text.length;
    for (const f of e.fields) {
      assert.ok(f.name.length <= 256);
      assert.ok(f.value.length <= 1024);
      total += f.name.length + f.value.length;
    }
    assert.ok(e.footer.text.length <= 2048);
    assert.ok(total <= 6000);
  });
});
