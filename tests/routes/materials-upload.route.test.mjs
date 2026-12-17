import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import { registerHooks } from "node:module";
import { existsSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { HttpResponse, http } from "msw";
import { setupServer } from "msw/node";

const stub = (code) => `data:text/javascript,${encodeURIComponent(code.trim())}`;

const state = {
  user: null,
  db: null,
  processUploadResult: null,
  processUploadCalls: [],
  createDirectUploadResult: null,
  validateUploadDescriptorCalls: [],
  createDirectUploadCalls: [],
  verifyDirectUploadResult: null,
  verifyDirectUploadCalls: [],
  finalizeDirectUploadResult: null,
  finalizeDirectUploadCalls: [],
  validateUploadPayloadCalls: [],
  validateImportPayloadResult: null,
  validateImportPayloadCalls: [],
  importInsertCalls: [],
  audits: [],
};

function resetState() {
  state.user = null;
  state.db = null;
  state.processUploadResult = null;
  state.processUploadCalls = [];
  state.createDirectUploadResult = { url: "https://uploads.pinata.cloud/signed", token: "tok", expiresIn: 60 };
  state.validateUploadDescriptorCalls = [];
  state.createDirectUploadCalls = [];
  state.verifyDirectUploadResult = { name: "file.pdf", type: "application/pdf", size: 10, cid: "bafyfilecid1234567890", url: "https://gateway.pinata.cloud/ipfs/bafyfilecid1234567890" };
  state.verifyDirectUploadCalls = [];
  state.finalizeDirectUploadResult = { success: true, status: "quarantined", storageKey: "bafyfilecid1234567890", contentHash: "hash", image: "", metadata: "https://gateway.pinata.cloud/ipfs/bafymeta" };
  state.finalizeDirectUploadCalls = [];
  state.validateUploadPayloadCalls = [];
  state.validateImportPayloadResult = null;
  state.validateImportPayloadCalls = [];
  state.importInsertCalls = [];
  state.audits = [];
}

const modules = {
  "next/server": stub(`
    export const NextResponse = {
      json(body, init = {}) {
        return new Response(JSON.stringify(body), {
          status: init.status ?? 200,
          headers: { "content-type": "application/json", ...(init.headers || {}) },
        });
      },
    };
  `),
  "@/lib/api/audit": stub(`
    export function auditLog(entry) { globalThis.__uploadRouteTest.audits.push(entry); }
  `),
  "@/lib/api/hardening": stub(`
    export async function withApiHardening(_request, _options, handler) { return handler(); }
  `),
  "@/lib/api/auth": stub(`
    export async function getUserFromCookie() { return globalThis.__uploadRouteTest.user ?? null; }
  `),
  "@/lib/mongodb": stub(`
    export async function getDb() { return globalThis.__uploadRouteTest.db; }
  `),
  "@/lib/logger": stub(`
    const logger = { warn() {}, error() {}, info() {}, child() { return logger; } };
    export function withRequestLogger(handler) { return handler; }
    export { logger };
    export default logger;
  `),
  "@/lib/ipfs/uploadService": stub(`
    export async function processUpload(args) {
      globalThis.__uploadRouteTest.processUploadCalls.push(args);
      if (globalThis.__uploadRouteTest.processUploadResult) return globalThis.__uploadRouteTest.processUploadResult;
      return { ok: true, payload: { success: true, status: "quarantined", storageKey: "cid", contentHash: "hash", image: "", metadata: "https://gateway/meta" } };
    }
    export async function finalizeDirectUpload(args) {
      globalThis.__uploadRouteTest.finalizeDirectUploadCalls.push(args);
      return globalThis.__uploadRouteTest.finalizeDirectUploadResult;
    }
  `),
  "@/lib/ipfs/directUpload": stub(`
    export function validateUploadDescriptor(input) {
      globalThis.__uploadRouteTest.validateUploadDescriptorCalls.push(input);
      if (!input?.name || input.name.length > 255) throw new Error("Invalid file name");
      if (!["application/pdf"].includes(input?.mimeType) && input?.kind !== "thumbnail") {
        // allow common types for test; real impl checks allowlist
      }
      if (!input?.mimeType) throw new Error("Unsupported file type");
      if (input.size > 100 * 1024 * 1024) throw new Error("File exceeds the 100MB limit");
      return { name: input.name.trim(), mimeType: input.mimeType, size: input.size, kind: input.kind || "material" };
    }
    export async function createDirectUpload(descriptor, uploader) {
      globalThis.__uploadRouteTest.createDirectUploadCalls.push({ descriptor, uploader });
      return globalThis.__uploadRouteTest.createDirectUploadResult;
    }
    export async function verifyDirectUpload(args) {
      globalThis.__uploadRouteTest.verifyDirectUploadCalls.push(args);
      if (globalThis.__uploadRouteTest.verifyDirectUploadResult instanceof Error) throw globalThis.__uploadRouteTest.verifyDirectUploadResult;
      return globalThis.__uploadRouteTest.verifyDirectUploadResult;
    }
  `),
  "@/lib/api/validation": stub(`
    export function validateUploadPayload(fields) {
      globalThis.__uploadRouteTest.validateUploadPayloadCalls.push(fields);
      if (!fields?.title) throw new Error("Title is required");
      return fields;
    }
  `),
  "@/lib/backend/materialImport": stub(`
    export class ImportValidationError extends Error {
      constructor(message, details = {}) { super(message); this.name = "ImportValidationError"; this.details = details; }
    }
    export function validateImportPayload(body) {
      globalThis.__uploadRouteTest.validateImportPayloadCalls.push(body);
      if (globalThis.__uploadRouteTest.validateImportPayloadResult) return globalThis.__uploadRouteTest.validateImportPayloadResult;
      return { dryRun: true, total: 0, valid: 0, invalid: 0, invalidRows: [] };
    }
  `),
};

const srcRoot = path.resolve("src");
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (Object.prototype.hasOwnProperty.call(modules, specifier)) {
      return { url: modules[specifier], shortCircuit: true };
    }
    if (specifier === "./audit" && context.parentURL?.includes("/src/lib/api/hardening.js")) {
      return { url: modules["@/lib/api/audit"], shortCircuit: true };
    }
    if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL?.startsWith("file:")) {
      const parentDir = path.dirname(fileURLToPath(context.parentURL));
      for (const candidate of [specifier, `${specifier}.js`, path.join(specifier, "index.js")]) {
        const absolute = path.resolve(parentDir, candidate);
        if (existsSync(absolute) && statSync(absolute).isFile()) {
          return { url: pathToFileURL(absolute).href, shortCircuit: true };
        }
      }
    }
    if (specifier.startsWith("@/")) {
      const relative = specifier.slice(2);
      for (const candidate of [relative, `${relative}.js`, path.join(relative, "index.js")]) {
        const absolute = path.join(srcRoot, candidate);
        if (existsSync(absolute) && statSync(absolute).isFile()) {
          return { url: pathToFileURL(absolute).href, shortCircuit: true };
        }
      }
    }
    return nextResolve(specifier, context);
  },
});

globalThis.__uploadRouteTest = state;

// Mock Pinata gateway/network calls with msw (Pinata SDK may fetch these endpoints).
const msw = setupServer(
  http.get("https://gateway.pinata.cloud/ipfs/:cid", () => HttpResponse.text("pdf-bytes")),
  http.get("https://api.pinata.cloud/*", () => HttpResponse.json({ files: [] })),
  http.post("https://api.pinata.cloud/*", () => HttpResponse.json({ ok: true })),
);

const uploadRoute = await import("../../src/app/api/materials/upload/route.js");
const uploadUrlRoute = await import("../../src/app/api/materials/upload-url/route.js");
const uploadFinalizeRoute = await import("../../src/app/api/materials/upload-finalize/route.js");
const importRoute = await import("../../src/app/api/materials/import/route.js");
const legacyUploadRoute = await import("../../src/app/api/upload/route.js");

before(() => msw.listen({ onUnhandledRequest: "bypass" }));
afterEach(() => msw.resetHandlers());
after(() => msw.close());
beforeEach(() => {
  resetState();
});

function makeFile(name, type, size, content = "hello") {
  const bytes = new Uint8Array(size).fill(97);
  const blob = new Blob([bytes], { type });
  return new File([blob], name, { type });
}

function formRequest(file, fields = {}, headers = {}) {
  const form = new FormData();
  if (file) form.set("file", file);
  for (const [k, v] of Object.entries(fields)) form.set(k, v);
  return new Request("http://localhost/api/materials/upload", { method: "POST", body: form, headers });
}

describe("POST /api/materials/upload", () => {
  it("returns 410 when legacy proxy uploads are disabled", async () => {
    const prev = process.env.ENABLE_LEGACY_PROXY_UPLOAD;
    process.env.ENABLE_LEGACY_PROXY_UPLOAD = "false";
    const res = await uploadRoute.POST(formRequest(makeFile("a.pdf", "application/pdf", 10)));
    const body = await res.json();
    assert.equal(res.status, 410);
    assert.match(body.error, /disabled/i);
    if (prev === undefined) delete process.env.ENABLE_LEGACY_PROXY_UPLOAD;
    else process.env.ENABLE_LEGACY_PROXY_UPLOAD = prev;
  });

  it("returns 202 and quarantined payload on happy path", async () => {
    state.processUploadResult = {
      ok: true,
      payload: { success: true, status: "quarantined", storageKey: "cid123", contentHash: "hash123", image: "", metadata: "https://gateway/meta" },
    };
    const file = makeFile("notes.pdf", "application/pdf", 128);
    const res = await uploadRoute.POST(formRequest(file, { title: "Notes" }, { "x-wallet-address": "GABC" }));
    const body = await res.json();
    assert.equal(res.status, 202);
    assert.equal(body.status, "quarantined");
    assert.equal(body.storageKey, "cid123");
    assert.equal(state.processUploadCalls.length, 1);
    assert.equal(state.processUploadCalls[0].uploaderAddress, "GABC");
    assert.equal(state.audits.at(-1).event, "upload_quarantined");
  });

  it("returns validation failure from pipeline (file size/type)", async () => {
    state.processUploadResult = {
      ok: false,
      status: 413,
      reason: "File exceeds limit",
      event: "upload_failed",
      auditReason: "file_too_large",
    };
    const res = await uploadRoute.POST(formRequest(makeFile("big.pdf", "application/pdf", 10)));
    const body = await res.json();
    assert.equal(res.status, 413);
    assert.equal(body.error, "File exceeds limit");
    assert.equal(state.audits.at(-1).event, "upload_failed");
    assert.equal(state.audits.at(-1).reason, "file_too_large");
  });
});

describe("POST /api/materials/upload-url", () => {
  it("rejects unauthenticated requests", async () => {
    state.user = null;
    const res = await uploadUrlRoute.POST(new Request("http://localhost/api/materials/upload-url", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "a.pdf", mimeType: "application/pdf", size: 100 }),
    }));
    const body = await res.json();
    assert.equal(res.status, 401);
    assert.equal(body.error, "Unauthorized");
  });

  it("rejects invalid upload descriptor (type/size validation)", async () => {
    state.user = { walletAddress: "GABC" };
    const res = await uploadUrlRoute.POST(new Request("http://localhost/api/materials/upload-url", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "a.exe", mimeType: "", size: 100 }),
    }));
    const body = await res.json();
    assert.equal(res.status, 400);
    assert.match(body.error, /unsupported|invalid/i);
  });

  it("returns signed upload payload on happy path", async () => {
    state.user = { walletAddress: "GABC" };
    state.createDirectUploadResult = { url: "https://uploads.pinata.cloud/signed", token: "jwt-token", expiresIn: 60 };
    const res = await uploadUrlRoute.POST(new Request("http://localhost/api/materials/upload-url", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "notes.pdf", mimeType: "application/pdf", size: 1024 }),
    }));
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.url, "https://uploads.pinata.cloud/signed");
    assert.equal(body.token, "jwt-token");
    assert.equal(state.createDirectUploadCalls[0].uploader, "GABC");
  });
});

describe("POST /api/materials/upload-finalize", () => {
  it("rejects unauthenticated requests", async () => {
    state.user = null;
    const res = await uploadFinalizeRoute.POST(new Request("http://localhost/api/materials/upload-finalize", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ cid: "bafyfilecid1234567890", token: "t", fields: { title: "T" } }),
    }));
    assert.equal(res.status, 401);
  });

  it("rejects mismatched/invalid pinned upload verification", async () => {
    state.user = { walletAddress: "GABC" };
    state.verifyDirectUploadResult = new Error("Pinned file size or type does not match the declared upload");
    const res = await uploadFinalizeRoute.POST(new Request("http://localhost/api/materials/upload-finalize", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ cid: "bafyfilecid1234567890", token: "t", fields: { title: "T" } }),
    }));
    const body = await res.json();
    assert.equal(res.status, 422);
    assert.match(body.error, /does not match/i);
  });

  it("rejects invalid metadata payload before finalizing", async () => {
    state.user = { walletAddress: "GABC" };
    const res = await uploadFinalizeRoute.POST(new Request("http://localhost/api/materials/upload-finalize", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ cid: "bafyfilecid1234567890", token: "t", fields: {} }),
    }));
    const body = await res.json();
    assert.equal(res.status, 422);
    assert.match(body.error, /title/i);
    assert.equal(state.finalizeDirectUploadCalls.length, 0);
  });

  it("finalizes a verified upload on happy path", async () => {
    state.user = { walletAddress: "GABC" };
    state.verifyDirectUploadResult = { name: "file.pdf", type: "application/pdf", size: 10, cid: "bafyfilecid1234567890", url: "https://gateway.pinata.cloud/ipfs/bafyfilecid1234567890" };
    state.finalizeDirectUploadResult = { success: true, status: "quarantined", storageKey: "bafyfilecid1234567890", contentHash: "hash", image: "", metadata: "https://gateway.pinata.cloud/ipfs/bafymeta" };
    const res = await uploadFinalizeRoute.POST(new Request("http://localhost/api/materials/upload-finalize", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ cid: "bafyfilecid1234567890", token: "tok", fields: { title: "My Notes", price: 1 } }),
    }));
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.status, "quarantined");
    assert.equal(state.verifyDirectUploadCalls[0].cid, "bafyfilecid1234567890");
    assert.equal(state.finalizeDirectUploadCalls[0].uploaderAddress, "GABC");
    assert.equal(state.finalizeDirectUploadCalls[0].file.cid, "bafyfilecid1234567890");
  });
});

describe("POST /api/materials/import", () => {
  it("rejects unauthenticated requests", async () => {
    state.user = null;
    const res = await importRoute.POST(new Request("http://localhost/api/materials/import", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ records: [] }),
    }));
    assert.equal(res.status, 401);
  });

  it("returns validation errors for invalid rows (no save)", async () => {
    state.user = { walletAddress: "GABC" };
    state.validateImportPayloadResult = {
      dryRun: false,
      total: 2,
      valid: 1,
      invalid: 1,
      invalidRows: [{ row: 2, errors: [{ field: "title", message: "Title is required" }] }],
      validRecords: [{ title: "Ok", storageKey: "cid" }],
    };
    const res = await importRoute.POST(new Request("http://localhost/api/materials/import", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ dryRun: false, records: [{ title: "Ok", storageKey: "cid" }, { storageKey: "x" }] }),
    }));
    const body = await res.json();
    assert.equal(res.status, 400);
    assert.equal(body.invalid, 1);
    assert.equal(body.invalidRows[0].row, 2);
    assert.equal(state.importInsertCalls.length, 0);
  });

  it("returns dry-run result without inserting", async () => {
    state.user = { walletAddress: "GABC" };
    state.validateImportPayloadResult = {
      dryRun: true,
      total: 1,
      valid: 1,
      invalid: 0,
      invalidRows: [],
      validRecords: [{ title: "Ok", storageKey: "cid" }],
    };
    const res = await importRoute.POST(new Request("http://localhost/api/materials/import", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ dryRun: true, records: [{ title: "Ok", storageKey: "cid" }] }),
    }));
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.dryRun, true);
    assert.match(body.message, /Dry-run/);
  });

  it("imports valid rows on happy path", async () => {
    state.user = { walletAddress: "GABC" };
    state.validateImportPayloadResult = {
      dryRun: false,
      total: 1,
      valid: 1,
      invalid: 0,
      invalidRows: [],
      validRecords: [{ title: "Ok", storageKey: "cid" }],
    };
    state.db = {
      collection(name) {
        return {
          async insertMany(docs) {
            state.importInsertCalls.push({ name, docs });
            return { insertedCount: docs.length };
          },
        };
      },
    };
    const res = await importRoute.POST(new Request("http://localhost/api/materials/import", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ dryRun: false, records: [{ title: "Ok", storageKey: "cid" }] }),
    }));
    const body = await res.json();
    assert.equal(res.status, 201);
    assert.equal(body.imported, 1);
    assert.equal(state.importInsertCalls[0].name, "materials");
    assert.equal(state.importInsertCalls[0].docs[0].userAddress, "GABC");
    assert.equal(state.audits.at(-1).event, "materials_imported");
  });
});

describe("POST /api/upload (deprecated alias)", () => {
  it("delegates to canonical upload and sets deprecation headers", async () => {
    state.processUploadResult = {
      ok: true,
      payload: { success: true, status: "quarantined", storageKey: "cid123", contentHash: "hash123", image: "", metadata: "https://gateway/meta" },
    };
    const res = await legacyUploadRoute.POST(formRequest(makeFile("notes.pdf", "application/pdf", 128), { title: "Notes" }));
    const body = await res.json();
    assert.equal(res.status, 202);
    assert.equal(body.storageKey, "cid123");
    assert.equal(res.headers.get("Deprecation"), "true");
    assert.equal(res.headers.get("Sunset"), "Fri, 31 Dec 2027 23:59:59 GMT");
    assert.match(res.headers.get("Link") || "", /\/api\/materials\/upload/);
    assert.equal(state.processUploadCalls.length, 1);
  });
});
