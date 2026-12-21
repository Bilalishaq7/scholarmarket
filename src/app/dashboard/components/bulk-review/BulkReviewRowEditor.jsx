"use client";

import { FaCheckCircle, FaExclamationTriangle } from "react-icons/fa";

const INPUT_CLASS =
  "w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm outline-none transition focus:border-slate-400";
const LABEL_CLASS =
  "mb-1 block text-xs font-semibold uppercase tracking-[0.18em] text-slate-500";

export default function BulkReviewRowEditor({ row, rowNumber, hasError, rowErrors, onUpdate }) {
  return (
    <article
      className={`rounded-3xl border p-5 transition ${
        hasError ? "border-red-200 bg-red-50/60" : "border-slate-200 bg-slate-50/50"
      }`}
    >
      <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <div className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">
            Row {rowNumber}
          </div>
          <div className="mt-1 text-sm font-semibold text-slate-900">
            {row.title || "Untitled material"}
          </div>
        </div>
        <div className="flex items-center gap-2">
          {hasError ? (
            <span className="inline-flex items-center gap-2 rounded-full bg-red-100 px-3 py-1 text-xs font-semibold text-red-700">
              <FaExclamationTriangle />
              Needs attention
            </span>
          ) : (
            <span className="inline-flex items-center gap-2 rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-700">
              <FaCheckCircle />
              Valid
            </span>
          )}
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <label className="block">
          <span className={LABEL_CLASS}>Title</span>
          <input
            type="text"
            value={row.title}
            onChange={(event) => onUpdate(row.id, "title", event.target.value)}
            className={INPUT_CLASS}
          />
        </label>
        <label className="block">
          <span className={LABEL_CLASS}>Storage key</span>
          <input
            type="text"
            value={row.storageKey}
            onChange={(event) => onUpdate(row.id, "storageKey", event.target.value)}
            className={INPUT_CLASS}
          />
        </label>
        <label className="block">
          <span className={LABEL_CLASS}>Price</span>
          <input
            type="number"
            step="0.01"
            value={row.price}
            onChange={(event) => onUpdate(row.id, "price", event.target.value)}
            className={INPUT_CLASS}
          />
        </label>
        <label className="block">
          <span className={LABEL_CLASS}>Visibility</span>
          <select
            value={row.visibility}
            onChange={(event) => onUpdate(row.id, "visibility", event.target.value)}
            className={INPUT_CLASS}
          >
            <option value="private">Private</option>
            <option value="public">Public</option>
            <option value="unlisted">Unlisted</option>
          </select>
        </label>
        <label className="block">
          <span className={LABEL_CLASS}>Category</span>
          <input
            type="text"
            value={row.category}
            onChange={(event) => onUpdate(row.id, "category", event.target.value)}
            className={INPUT_CLASS}
          />
        </label>
        <label className="block">
          <span className={LABEL_CLASS}>Subject</span>
          <input
            type="text"
            value={row.subject}
            onChange={(event) => onUpdate(row.id, "subject", event.target.value)}
            className={INPUT_CLASS}
          />
        </label>
        <label className="block">
          <span className={LABEL_CLASS}>Level</span>
          <input
            type="text"
            value={row.level}
            onChange={(event) => onUpdate(row.id, "level", event.target.value)}
            className={INPUT_CLASS}
          />
        </label>
        <label className="block md:col-span-2 xl:col-span-3">
          <span className={LABEL_CLASS}>Description</span>
          <textarea
            rows={3}
            value={row.description}
            onChange={(event) => onUpdate(row.id, "description", event.target.value)}
            className={INPUT_CLASS}
          />
        </label>
        <label className="block md:col-span-2 xl:col-span-3">
          <span className={LABEL_CLASS}>Short summary</span>
          <textarea
            rows={2}
            value={row.shortSummary}
            onChange={(event) => onUpdate(row.id, "shortSummary", event.target.value)}
            className={INPUT_CLASS}
          />
        </label>
        <label className="block md:col-span-2 xl:col-span-3">
          <span className={LABEL_CLASS}>Usage rights</span>
          <textarea
            rows={2}
            value={row.usageRights}
            onChange={(event) => onUpdate(row.id, "usageRights", event.target.value)}
            className={INPUT_CLASS}
          />
        </label>
        <label className="block">
          <span className={LABEL_CLASS}>Cover image URL</span>
          <input
            type="url"
            value={row.coverImageUrl}
            onChange={(event) => onUpdate(row.id, "coverImageUrl", event.target.value)}
            className={INPUT_CLASS}
          />
        </label>
        <label className="block">
          <span className={LABEL_CLASS}>Thumbnail URL</span>
          <input
            type="url"
            value={row.thumbnailUrl}
            onChange={(event) => onUpdate(row.id, "thumbnailUrl", event.target.value)}
            className={INPUT_CLASS}
          />
        </label>
        <label className="block md:col-span-2 xl:col-span-3">
          <span className={LABEL_CLASS}>Learning outcomes</span>
          <textarea
            rows={2}
            value={row.learningOutcomesText}
            onChange={(event) => onUpdate(row.id, "learningOutcomesText", event.target.value)}
            className={INPUT_CLASS}
          />
        </label>
        <label className="block md:col-span-2 xl:col-span-3">
          <span className={LABEL_CLASS}>Table of contents</span>
          <textarea
            rows={2}
            value={row.tableOfContentsText}
            onChange={(event) => onUpdate(row.id, "tableOfContentsText", event.target.value)}
            className={INPUT_CLASS}
          />
        </label>
        <label className="block md:col-span-2 xl:col-span-3">
          <span className={LABEL_CLASS}>Sample notes</span>
          <textarea
            rows={2}
            value={row.sampleNotesText}
            onChange={(event) => onUpdate(row.id, "sampleNotesText", event.target.value)}
            className={INPUT_CLASS}
          />
        </label>
      </div>

      {rowErrors.length > 0 ? (
        <div className="mt-4 rounded-2xl border border-red-200 bg-white px-4 py-3 text-sm text-red-800">
          <div className="font-semibold">Validation issues</div>
          <ul className="mt-2 space-y-1">
            {rowErrors.map((item, errorIndex) => (
              <li key={`${row.id}-error-${errorIndex}`}>• {item.field}: {item.message}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </article>
  );
}
