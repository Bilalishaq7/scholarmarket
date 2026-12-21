"use client";

import { FaInfoCircle, FaPaperPlane, FaSave, FaSyncAlt } from "react-icons/fa";

export function BulkReviewActionBar({
  fileName,
  emptyState,
  rowCount,
  validRowCount,
  invalidRowCount,
  isValidating,
  isPublishing,
  onValidate,
  onSaveDraft,
  onPublish,
}) {
  return (
    <div className="flex flex-col gap-3 border-b border-slate-200 p-5 md:flex-row md:items-center md:justify-between">
      <div>
        <div className="text-sm font-semibold text-slate-900">
          {fileName || "No file selected"}
        </div>
        <p className="mt-1 text-sm text-slate-600">
          {emptyState
            ? "Drop in a structured file to begin review."
            : `${rowCount} row(s) loaded. ${validRowCount} valid and ${invalidRowCount} needing attention.`}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onValidate}
          disabled={rowCount === 0 || isValidating}
          className="inline-flex items-center gap-2 rounded-2xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <FaSyncAlt className={isValidating ? "animate-spin" : ""} />
          {isValidating ? "Validating..." : "Validate rows"}
        </button>
        <button
          type="button"
          onClick={onSaveDraft}
          disabled={rowCount === 0}
          className="inline-flex items-center gap-2 rounded-2xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <FaSave />
          Save draft
        </button>
        <button
          type="button"
          onClick={onPublish}
          disabled={rowCount === 0 || validRowCount === 0 || isPublishing}
          className="inline-flex items-center gap-2 rounded-2xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <FaPaperPlane />
          {isPublishing ? "Publishing..." : "Publish valid rows"}
        </button>
      </div>
    </div>
  );
}

export default function BulkReviewSubmitPanel({
  rowCount,
  validRowCount,
  invalidRowCount,
  status,
}) {
  return (
    <aside className="space-y-4">
      <div className="rounded-3xl border border-slate-200 bg-slate-950 p-6 text-white">
        <div className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-400">
          Review summary
        </div>
        <div className="mt-4 grid grid-cols-2 gap-3">
          <div className="rounded-2xl bg-white/5 p-4">
            <div className="text-[11px] uppercase tracking-[0.16em] text-slate-400">Rows</div>
            <div className="mt-1 text-2xl font-semibold">{rowCount}</div>
          </div>
          <div className="rounded-2xl bg-white/5 p-4">
            <div className="text-[11px] uppercase tracking-[0.16em] text-slate-400">Valid</div>
            <div className="mt-1 text-2xl font-semibold">{validRowCount}</div>
          </div>
          <div className="rounded-2xl bg-white/5 p-4">
            <div className="text-[11px] uppercase tracking-[0.16em] text-slate-400">Needs fix</div>
            <div className="mt-1 text-2xl font-semibold">{invalidRowCount}</div>
          </div>
          <div className="rounded-2xl bg-white/5 p-4">
            <div className="text-[11px] uppercase tracking-[0.16em] text-slate-400">State</div>
            <div className="mt-1 text-sm font-semibold capitalize">{status}</div>
          </div>
        </div>
      </div>

      <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <FaInfoCircle className="text-slate-500" />
          Workflow
        </div>
        <ol className="mt-4 space-y-3 text-sm leading-6 text-slate-600">
          <li>1. Upload JSON or CSV with material metadata.</li>
          <li>2. Review the parsed rows and fix invalid entries inline.</li>
          <li>3. Save a local draft or publish only the valid rows.</li>
        </ol>
      </div>
    </aside>
  );
}
