// Property-based tests for the API input sanitisers (issue #271).
//
// Runs under `node --test` with fast-check. Every run uses a random seed; on
// failure the seed (and fast-check's shrink path) is printed so the exact case
// can be replayed:
//
//   FC_SEED=<seed> node --test tests/backend/validation.property.test.mjs
//
// FC_NUM_RUNS overrides the number of generated cases per property.
//
// Tests marked `todo` describe properties the current sanitisers do NOT meet.
// They still run and print their counterexamples (the "report"), but a
// failure there does not fail the suite. When a sanitiser is hardened, drop
// the `todo` option so the property becomes a regression test.

import assert from "node:assert/strict";
import { test } from "node:test";
import fc from "fast-check";

import {
  normalizeStringList,
  sanitizeObject,
  sanitizeString,
} from "../../src/lib/api/validation.js";
import { sanitizeString as authSanitizeString } from "../../src/lib/api/auth.js";

const SEED =
  process.env.FC_SEED !== undefined
    ? Number(process.env.FC_SEED)
    : Math.floor(Math.random() * 2 ** 31);
const NUM_RUNS = Number(process.env.FC_NUM_RUNS || 300);

const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

/**
 * Runs `property` with the file-wide seed. On failure, prints the seed and
 * counterexample (plus any `describeFailure` lines) and fails the test.
 */
function checkProperty(t, property, { numRuns = NUM_RUNS, describeFailure } = {}) {
  const details = fc.check(property, { seed: SEED, numRuns });
  if (!details.failed) return;

  const lines = [
    `fast-check seed: ${details.seed}` +
      (details.counterexamplePath ? ` (path: ${details.counterexamplePath})` : ""),
    `reproduce with: FC_SEED=${details.seed} node --test tests/backend/validation.property.test.mjs`,
  ];
  if (describeFailure && details.counterexample) {
    lines.push(...describeFailure(...details.counterexample));
  }
  for (const line of lines) {
    t.diagnostic(line);
    console.error(`[${t.name}] ${line}`);
  }

  assert.fail(`${fc.defaultReportMessage(details) ?? "Property failed"}\n${lines.join("\n")}`);
}

/* -------------------------------------------------------------------------- */
/* Arbitraries                                                                */
/* -------------------------------------------------------------------------- */

const controlChar = fc
  .constantFrom(...[...Array(0x20).keys(), 0x7f])
  .map((code) => String.fromCharCode(code));

const whitespace = fc.constantFrom(" ", "\t", "\n", "\r", " ", " ", "﻿");

/** Strings mixing arbitrary code points, control characters and whitespace. */
const messyString = fc
  .array(
    fc.oneof(
      fc.string({ unit: "binary", maxLength: 8 }),
      controlChar,
      whitespace,
      fc.constant("<script>"),
    ),
    { maxLength: 40 },
  )
  .map((parts) => parts.join(""));

/** Anything an API body field might contain. */
const anyFieldValue = fc.oneof(
  messyString,
  fc.integer(),
  fc.double(),
  fc.boolean(),
  fc.constant(null),
  fc.constant(undefined),
);

const maxLengthArb = fc.integer({ min: 0, max: 200 });

const scriptPayload = fc.constantFrom(
  "<script>alert(1)</script>",
  "<SCRIPT SRC=//evil.example/x.js></SCRIPT>",
  "<ScRiPt>fetch('/api')</ScRiPt>",
  // Control characters are stripped, which re-joins a split tag.
  "<scr\u0000ipt>alert(1)</script>",
  "<script\u0008>alert(1)</script>",
);

const word = fc.stringMatching(/^[a-z0-9]{1,10}$/);

/* -------------------------------------------------------------------------- */
/* sanitizeString (validation.js and auth.js)                                  */
/* -------------------------------------------------------------------------- */

const SANITIZERS = [
  ["validation.js", sanitizeString],
  ["auth.js", authSanitizeString],
];

for (const [source, sanitize] of SANITIZERS) {
  test(`${source} sanitizeString never returns more than maxLength characters`, (t) => {
    checkProperty(
      t,
      fc.property(anyFieldValue, maxLengthArb, (value, maxLength) => {
        const out = sanitize(value, { maxLength });
        assert.equal(typeof out, "string");
        assert.ok(out.length <= maxLength, `length ${out.length} > maxLength ${maxLength}`);
      }),
    );
  });

  test(`${source} sanitizeString respects the 5000 character default`, (t) => {
    checkProperty(
      t,
      fc.property(fc.string({ minLength: 4990, maxLength: 6000 }), (value) => {
        assert.ok(sanitize(value).length <= 5000);
      }),
      { numRuns: 50 },
    );
  });

  test(`${source} sanitizeString strips control characters and outer whitespace`, (t) => {
    checkProperty(
      t,
      fc.property(anyFieldValue, (value) => {
        const out = sanitize(value, { maxLength: 10_000 });
        assert.ok(!CONTROL_CHARS.test(out), `control character in ${JSON.stringify(out)}`);
        assert.equal(out, out.trim());
      }),
    );
  });

  test(`${source} sanitizeString is idempotent when nothing is truncated`, (t) => {
    checkProperty(
      t,
      fc.property(anyFieldValue, (value) => {
        const once = sanitize(value, { maxLength: 10_000 });
        assert.equal(sanitize(once, { maxLength: 10_000 }), once);
      }),
    );
  });

  test(
    `${source} sanitizeString is idempotent when the input is truncated`,
    {
      todo:
        "Known gap: trim() runs before slice(), so a cut can leave trailing whitespace " +
        "that a second pass removes (e.g. 'ab cd' with maxLength 3 -> 'ab ' -> 'ab').",
    },
    (t) => {
      checkProperty(
        t,
        fc.property(messyString, maxLengthArb, (value, maxLength) => {
          const once = sanitize(value, { maxLength });
          assert.equal(sanitize(once, { maxLength }), once);
        }),
        {
          describeFailure: (value, maxLength) => [
            `input ${JSON.stringify(value)} maxLength ${maxLength}: once=${JSON.stringify(
              sanitize(value, { maxLength }),
            )} twice=${JSON.stringify(sanitize(sanitize(value, { maxLength }), { maxLength }))}`,
          ],
        },
      );
    },
  );

  test(
    `${source} sanitizeString never returns a <script tag`,
    {
      todo:
        "Known gap: sanitizeString only strips control characters and trims; " +
        "<script> markup passes through unchanged.",
    },
    (t) => {
      checkProperty(
        t,
        fc.property(messyString, scriptPayload, messyString, (before, payload, after) => {
          const out = sanitize(`${before}${payload}${after}`);
          assert.ok(!/<script/i.test(out), `script tag survived: ${JSON.stringify(out)}`);
        }),
        {
          describeFailure: (before, payload, after) => [
            `leaked: ${JSON.stringify(sanitize(`${before}${payload}${after}`))}`,
          ],
        },
      );
    },
  );
}

test("auth.js and validation.js sanitizeString agree on every input", (t) => {
  checkProperty(
    t,
    fc.property(anyFieldValue, maxLengthArb, (value, maxLength) => {
      assert.equal(authSanitizeString(value, { maxLength }), sanitizeString(value, { maxLength }));
    }),
  );
});

/* -------------------------------------------------------------------------- */
/* normalizeStringList                                                         */
/* -------------------------------------------------------------------------- */

const listItem = fc.oneof(
  messyString,
  word,
  fc.constantFrom("", " ", "   ", "\t\n", "\u0000", " \u0007 "),
  fc.constant(null),
  fc.constant(undefined),
);

const listOptions = fc.record({
  maxItems: fc.integer({ min: 1, max: 12 }),
  maxLength: fc.integer({ min: 1, max: 60 }),
});

test("normalizeStringList drops empty values and respects its limits", (t) => {
  checkProperty(
    t,
    fc.property(fc.array(listItem, { maxLength: 25 }), listOptions, (items, options) => {
      const out = normalizeStringList(items, options);
      const nonEmptyInputs = items.filter((item) => sanitizeString(item, options) !== "").length;

      assert.ok(Array.isArray(out));
      assert.equal(out.length, Math.min(options.maxItems, nonEmptyInputs));
      for (const item of out) {
        assert.equal(typeof item, "string");
        assert.notEqual(item.trim(), "", `empty value kept: ${JSON.stringify(item)}`);
        assert.ok(item.length <= options.maxLength);
        assert.ok(!CONTROL_CHARS.test(item));
      }
    }),
  );
});

test("normalizeStringList splits strings on commas and newlines and drops empty parts", (t) => {
  checkProperty(
    t,
    fc.property(
      fc.array(fc.oneof(word, fc.constantFrom("", " ", "\t")), { maxLength: 15 }),
      fc.constantFrom(",", "\n", "\r\n", " , "),
      listOptions,
      (parts, separator, options) => {
        const out = normalizeStringList(parts.join(separator), options);
        assert.ok(out.length <= options.maxItems);
        for (const item of out) {
          assert.notEqual(item.trim(), "");
          assert.ok(!item.includes(","), `comma kept in ${JSON.stringify(item)}`);
          assert.ok(!item.includes("\n"), `newline kept in ${JSON.stringify(item)}`);
        }
      },
    ),
  );
});

test("normalizeStringList returns [] for missing or non-list values", (t) => {
  checkProperty(
    t,
    fc.property(
      fc.oneof(fc.constant(null), fc.constant(undefined), fc.integer(), fc.boolean(), fc.object()),
      (value) => {
        assert.deepEqual(normalizeStringList(value), []);
      },
    ),
  );
});

test(
  "normalizeStringList removes duplicates",
  {
    todo:
      "Known gap: normalizeStringList sanitises, drops empty values and caps the list, " +
      "but does not de-duplicate, so repeated tags or keywords are kept.",
  },
  (t) => {
    checkProperty(
      t,
      fc.property(
        fc.array(word, { minLength: 1, maxLength: 4 }).map((words) => [...words, words[0]]),
        (items) => {
          const out = normalizeStringList(items, { maxItems: 20 });
          assert.equal(new Set(out).size, out.length, `duplicates kept: ${JSON.stringify(out)}`);
        },
      ),
      {
        describeFailure: (items) => [
          `input ${JSON.stringify(items)} -> ${JSON.stringify(normalizeStringList(items, { maxItems: 20 }))}`,
        ],
      },
    );
  },
);

/* -------------------------------------------------------------------------- */
/* sanitizeObject                                                              */
/* -------------------------------------------------------------------------- */

// Prefixed so generated keys never collide with Object.prototype members.
const fieldKey = fc.stringMatching(/^f_[a-zA-Z0-9_]{0,15}$/);

test("sanitizeObject sanitises top-level string values within their field limits", (t) => {
  checkProperty(
    t,
    fc.property(
      fc.dictionary(fieldKey, fc.oneof(messyString, fc.integer(), fc.boolean()), { maxKeys: 10 }),
      fc.dictionary(fieldKey, fc.integer({ min: 1, max: 50 }), { maxKeys: 10 }),
      (input, fieldLimits) => {
        const out = sanitizeObject(input, fieldLimits);
        assert.deepEqual(Object.keys(out).sort(), Object.keys(input).sort());
        for (const [key, value] of Object.entries(out)) {
          if (typeof input[key] !== "string") {
            assert.equal(value, input[key]);
            continue;
          }
          assert.ok(value.length <= (fieldLimits[key] || 5000));
          assert.ok(!CONTROL_CHARS.test(value));
          assert.equal(value, value.trimStart());
        }
      },
    ),
  );
});

test("sanitizeObject caps keys at 80 characters and strips their control characters", (t) => {
  checkProperty(
    t,
    fc.property(fc.dictionary(fc.string({ unit: "binary", maxLength: 200 }), word), (input) => {
      for (const key of Object.keys(sanitizeObject(input))) {
        assert.ok(key.length <= 80, `key too long: ${key.length}`);
        assert.ok(!CONTROL_CHARS.test(key));
      }
    }),
  );
});

const OPERATOR_KEYS = ["$where", "$gt", "$gte", "$lt", "$ne", "$in", "$regex", "$expr", "$or"];
const operatorKey = fc.constantFrom(...OPERATOR_KEYS);
const nestedKey = fc.oneof(fieldKey, operatorKey);

const { node: nestedValue } = fc.letrec((tie) => ({
  node: fc.oneof(
    { depthSize: "small", withCrossShrink: true },
    fc.oneof(word, fc.integer(), fc.boolean(), fc.constant(null)),
    fc.dictionary(nestedKey, tie("node"), { maxKeys: 4 }),
    fc.array(tie("node"), { maxLength: 3 }),
  ),
}));

const queryLikePayload = fc.dictionary(nestedKey, nestedValue, { minKeys: 1, maxKeys: 5 });

/** Paths of every `$`-prefixed key in `value`, at any depth. */
function findOperatorKeys(value, path = "$root", seen = new Set()) {
  if (value === null || typeof value !== "object" || seen.has(value)) return [];
  seen.add(value);
  const found = [];
  for (const [key, child] of Object.entries(value)) {
    const childPath = Array.isArray(value) ? `${path}[${key}]` : `${path}.${key}`;
    if (!Array.isArray(value) && key.startsWith("$")) found.push(childPath);
    found.push(...findOperatorKeys(child, childPath, seen));
  }
  return found;
}

test(
  "sanitizeObject strips or rejects MongoDB operator keys at any depth",
  {
    todo:
      "Known gap: sanitizeObject only sanitises top-level keys and string values; " +
      "$-prefixed keys ($where, $gt, ...) are kept, and nested objects are returned untouched.",
  },
  (t) => {
    const leaks = (input) => {
      try {
        return findOperatorKeys(sanitizeObject(input));
      } catch {
        return []; // Rejecting the payload is an acceptable outcome.
      }
    };

    // Report the concrete leaks for a representative payload as well as any
    // generated counterexample.
    const sample = { $where: "sleep(1000)", f_filter: { price: { $gt: 0 } }, f_list: [{ $ne: null }] };
    for (const path of leaks(sample)) t.diagnostic(`operator key got through: ${path}`);

    checkProperty(
      t,
      fc.property(queryLikePayload, (input) => {
        const found = leaks(input);
        assert.deepEqual(found, [], `operator keys got through: ${found.join(", ")}`);
      }),
      {
        describeFailure: (input) => [
          `input ${JSON.stringify(input)}`,
          ...leaks(input).map((path) => `operator key got through: ${path}`),
        ],
      },
    );
  },
);
