"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  normalizeRow,
  parseStructuredFile,
  safeJson,
  toImportRecord,
} from "./bulkReviewUtils";

export function useBulkReview(initialUser) {
  const storageKey = useMemo(() => {
    const identifier = initialUser?.walletAddress || initialUser?.email || "creator";
    return `scholarmarket.bulk-import-draft:${identifier.toLowerCase()}`;
  }, [initialUser]);

  const [fileName, setFileName] = useState("");
  const [rows, setRows] = useState([]);
  const [validation, setValidation] = useState(null);
  const [status, setStatus] = useState("empty");
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);
  const [isValidating, setIsValidating] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);

  useEffect(() => {
    const draft = typeof window === "undefined" ? null : safeJson(window.localStorage.getItem(storageKey));
    if (!draft || !Array.isArray(draft.rows) || draft.rows.length === 0) return;
    setFileName(draft.fileName || "Saved draft");
    setRows(draft.rows);
    setStatus("draft");
  }, [storageKey]);

  const invalidRowSet = useMemo(() => {
    const set = new Set();
    for (const entry of validation?.invalidRows || []) {
      set.add(entry.row);
    }
    return set;
  }, [validation]);

  const validRowCount = rows.length - invalidRowSet.size;
  const invalidRowCount = invalidRowSet.size;
  const emptyState = rows.length === 0;

  const getRowErrors = useCallback(
    (rowNumber) => validation?.invalidRows?.find((entry) => entry.row === rowNumber)?.errors || [],
    [validation]
  );

  const updateRow = useCallback((id, field, value) => {
    setRows((current) => current.map((row) => (row.id === id ? { ...row, [field]: value } : row)));
    setStatus("dirty");
  }, []);

  const validateRows = useCallback(
    async (sourceRows = rows, options = {}) => {
      if (!sourceRows.length) {
        setValidation(null);
        return null;
      }

      setIsValidating(true);
      setError(null);
      setSuccess(null);

      try {
        const response = await fetch("/api/materials/import", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            format: "json",
            dryRun: true,
            records: sourceRows.map(toImportRecord),
          }),
        });

        const data = await response.json();
        setValidation(data);
        setStatus(response.ok ? "validated" : "needs-attention");
        if (!response.ok && data?.invalidRows?.length && !options.silent) {
          setError(
            `${data.invalidRows.length} row(s) need attention. Edit the highlighted records and validate again.`
          );
        } else if (response.ok && !options.silent) {
          setSuccess(
            options.fileName
              ? `${options.fileName} parsed successfully. ${data.valid} valid row(s) are ready for review.`
              : `${data.valid} row(s) are ready for review.`
          );
        }
        return data;
      } catch (err) {
        setStatus("error");
        if (!options.silent) {
          setError(err?.message || "Validation request failed.");
        }
        return null;
      } finally {
        setIsValidating(false);
      }
    },
    [rows]
  );

  const handleFile = useCallback(
    async (event) => {
      const file = event.target.files?.[0];
      if (!file) return;

      setError(null);
      setSuccess(null);
      setValidation(null);
      setStatus("loading");
      setFileName(file.name);

      try {
        const text = await file.text();
        const parsedRows = parseStructuredFile(text, file.name).map((record, index) => normalizeRow(record, index));
        setRows(parsedRows);
        setStatus("ready");
        await validateRows(parsedRows, { fileName: file.name });
      } catch (err) {
        setRows([]);
        setStatus("error");
        setError(err?.message || "Unable to read the file.");
      }
    },
    [validateRows]
  );

  const saveDraft = useCallback(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(
      storageKey,
      JSON.stringify({
        fileName,
        rows,
        savedAt: new Date().toISOString(),
      })
    );
    setSuccess("Draft saved locally.");
    setStatus("draft");
  }, [fileName, rows, storageKey]);

  const publishValidRows = useCallback(async () => {
    const latestValidation = await validateRows(rows, { silent: true });
    const latestInvalidRows = new Set((latestValidation?.invalidRows || []).map((entry) => entry.row));
    const validRows = rows.filter((_, index) => !latestInvalidRows.has(index + 1));

    if (validRows.length === 0) {
      setError("There are no valid rows to publish.");
      return;
    }

    setIsPublishing(true);
    setError(null);
    setSuccess(null);

    try {
      const response = await fetch("/api/materials/import", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          format: "json",
          dryRun: false,
          records: validRows.map(toImportRecord),
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data?.error || data?.message || "Publish failed.");
      }

      setSuccess(`${data.imported || validRows.length} row(s) published. ${latestInvalidRows.size} invalid row(s) were skipped.`);
      setStatus("published");
      if (typeof window !== "undefined") {
        window.localStorage.removeItem(storageKey);
      }
    } catch (err) {
      setStatus("error");
      setError(err?.message || "Publish failed.");
    } finally {
      setIsPublishing(false);
    }
  }, [rows, storageKey, validateRows]);

  return {
    storageKey,
    fileName,
    rows,
    validation,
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
  };
}
