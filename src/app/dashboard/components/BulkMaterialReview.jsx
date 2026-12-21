"use client";

import {
  FaCloudUploadAlt,
  FaExclamationTriangle,
  FaFileAlt,
  FaFileCode,
  FaFileCsv,
  FaInfoCircle,
} from "react-icons/fa";
import { useBulkReview } from "./bulk-review/useBulkReview";
import BulkReviewRowEditor from "./bulk-review/BulkReviewRowEditor";
import BulkReviewSubmitPanel, { BulkReviewActionBar } from "./bulk-review/BulkReviewSubmitPanel";

export default function BulkMaterialReview({ initialUser }) {
  const {
    fileName,
    rows,
    status,
    error,
    success,
    isValidating,
    isPublishing,
    invalidRowSet,
    validRowCount,
    invalidRowCount,
    emptyState,
    getRowErrors,
    updateRow,
    handleFile,
    validateRows,
    saveDraft,
    publishValidRows,
  } = useBulkReview(initialUser);

  return (
    <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
      <div className="mb-8 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full bg-slate-950 px-3 py-1 text-xs font-semibold uppercase tracking-[0.2em] text-white">
            <FaFileAlt />
            Bulk material review
          </div>
          <h1 className="mt-4 text-3xl font-semibold tracking-tight text-slate-950">
            Review parsed rows before anything is published.
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-600">
            Upload a JSON or CSV file, inspect the parsed rows, fix invalid entries inline, save a local draft, then publish only the valid rows.
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
          <div className="mb-1 flex items-center gap-2 font-semibold text-slate-900">
            <FaExclamationTriangle className="text-amber-500" />
            No secrets required
          </div>
          <p>Only listing metadata is imported. Secret credentials are never requested.</p>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <section className="space-y-6">
          {error ? (
            <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
              {error}
            </div>
          ) : null}

          {success ? (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
              {success}
            </div>
          ) : null}

          <div className="rounded-3xl border border-dashed border-slate-300 bg-slate-50 p-5">
            <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
              <div>
                <div className="text-sm font-semibold text-slate-900">Upload a structured file</div>
                <p className="mt-1 text-sm text-slate-600">
                  Supported inputs: JSON arrays, JSON records objects, and CSV with headers.
                </p>
              </div>
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-2xl bg-slate-950 px-4 py-3 text-sm font-semibold text-white transition hover:bg-slate-800">
                <FaCloudUploadAlt />
                <input
                  type="file"
                  accept=".json,.csv,application/json,text/csv"
                  onChange={handleFile}
                  className="hidden"
                />
                Choose file
              </label>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-3 text-xs text-slate-500">
              <span className="inline-flex items-center gap-2 rounded-full bg-white px-3 py-1 font-medium text-slate-700">
                <FaFileCode />
                JSON
              </span>
              <span className="inline-flex items-center gap-2 rounded-full bg-white px-3 py-1 font-medium text-slate-700">
                <FaFileCsv />
                CSV
              </span>
              <span className="inline-flex items-center gap-2 rounded-full bg-white px-3 py-1 font-medium text-slate-700">
                <FaInfoCircle />
                Edit invalid rows inline
              </span>
            </div>
          </div>

          <div className="rounded-3xl border border-slate-200 bg-white">
            <BulkReviewActionBar
              fileName={fileName}
              emptyState={emptyState}
              rowCount={rows.length}
              validRowCount={validRowCount}
              invalidRowCount={invalidRowCount}
              isValidating={isValidating}
              isPublishing={isPublishing}
              onValidate={() => validateRows()}
              onSaveDraft={saveDraft}
              onPublish={publishValidRows}
            />

            {emptyState ? (
              <div className="grid place-items-center px-6 py-16 text-center">
                <div className="max-w-md">
                  <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-500">
                    <FaFileAlt />
                  </div>
                  <h2 className="mt-4 text-lg font-semibold text-slate-900">No rows loaded yet</h2>
                  <p className="mt-2 text-sm leading-6 text-slate-600">
                    Upload a CSV or JSON file to review parsed materials before publishing them to the catalog.
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-4 p-5">
                {rows.map((row, index) => {
                  const rowNumber = index + 1;
                  return (
                    <BulkReviewRowEditor
                      key={row.id}
                      row={row}
                      rowNumber={rowNumber}
                      hasError={invalidRowSet.has(rowNumber)}
                      rowErrors={getRowErrors(rowNumber)}
                      onUpdate={updateRow}
                    />
                  );
                })}
              </div>
            )}
          </div>
        </section>

        <BulkReviewSubmitPanel
          rowCount={rows.length}
          validRowCount={validRowCount}
          invalidRowCount={invalidRowCount}
          status={status}
        />
      </div>
    </div>
  );
}
