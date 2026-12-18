"use client";

import React, { useMemo, useState } from "react";
import "./moderation.css";
import { useModerationQueue, useResolveReport } from "@/hooks/api/useModeration";
import { QueryStateProvider } from "@/components/common/QueryStateProvider";
import Pagination from "@/components/ui/Pagination";
import ModerationFilters, { DEFAULT_REASONS } from "./components/ModerationFilters";
import ModerationTable from "./components/ModerationTable";
import ReportDetailPanel from "./components/ReportDetailPanel";

const INITIAL_FILTERS = { status: "all", reason: "all", date: "all", search: "" };
const PAGE_SIZE = 20;
const DAY_MS = 24 * 60 * 60 * 1000;

function AccessDenied() {
  return (
    <section className="admin-moderation" data-testid="moderation-access-denied">
      <h2 className="title">Access denied</h2>
      <p className="empty">Content moderation is available to administrators only.</p>
    </section>
  );
}

function filterReports(items, filters) {
  const query = filters.search.trim().toLowerCase();
  const now = Date.now();

  return items.filter((item) => {
    if (filters.status !== "all" && item.status !== filters.status) return false;
    if (filters.reason !== "all" && item.reason !== filters.reason) return false;
    if (query) {
      const title = (item.materialTitle || item.materialId || "").toLowerCase();
      const reporter = (item.reporterAddress || "").toLowerCase();
      if (!title.includes(query) && !reporter.includes(query)) return false;
    }
    if (filters.date !== "all" && item.createdAt) {
      const ageMs = now - new Date(item.createdAt).getTime();
      if (filters.date === "today" && ageMs > DAY_MS) return false;
      if (filters.date === "7d" && ageMs > 7 * DAY_MS) return false;
      if (filters.date === "30d" && ageMs > 30 * DAY_MS) return false;
    }
    return true;
  });
}

function ModerationDashboard() {
  const queueQuery = useModerationQueue();
  const resolveReport = useResolveReport();

  const [filters, setFilters] = useState(INITIAL_FILTERS);
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [activeReport, setActiveReport] = useState(null);
  const [isBulkProcessing, setIsBulkProcessing] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const rawItems = useMemo(() => queueQuery.data?.items ?? [], [queueQuery.data]);
  const availableReasons = useMemo(
    () => Array.from(new Set([...DEFAULT_REASONS, ...rawItems.map((item) => item.reason).filter(Boolean)])),
    [rawItems]
  );

  const filteredItems = useMemo(() => filterReports(rawItems, filters), [rawItems, filters]);
  const totalPages = Math.max(1, Math.ceil(filteredItems.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const paginatedItems = useMemo(
    () => filteredItems.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE),
    [filteredItems, currentPage]
  );

  if (queueQuery.error?.status === 401 || queueQuery.error?.status === 403) {
    return <AccessDenied />;
  }

  const pendingId = resolveReport.isPending ? resolveReport.variables?.reportId : null;

  const handleFilterChange = (updates) => {
    setFilters((prev) => ({ ...prev, ...updates }));
    setPage(1);
  };

  const handleResetFilters = () => {
    setFilters(INITIAL_FILTERS);
    setPage(1);
  };

  const handleResolve = (reportId, action, notes) => {
    resolveReport.mutate(
      { reportId, action, notes },
      {
        onSuccess: () => {
          setSelectedIds((prev) => {
            const next = new Set(prev);
            next.delete(reportId);
            return next;
          });
          setActiveReport((prev) => (prev?.id === reportId ? null : prev));
        },
      }
    );
  };

  const handleBulkAction = async (action) => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;

    setIsBulkProcessing(true);
    setFeedback(null);
    const results = await Promise.allSettled(
      ids.map((reportId) => resolveReport.mutateAsync({ reportId, action }))
    );

    const failedIds = new Set();
    results.forEach((result, index) => {
      if (result.status === "rejected") failedIds.add(ids[index]);
    });

    const succeeded = ids.length - failedIds.size;
    setSelectedIds(failedIds);
    setActiveReport((prev) => (prev && !failedIds.has(prev.id) ? null : prev));
    setFeedback({
      type: failedIds.size === 0 ? "success" : "warning",
      message:
        failedIds.size === 0
          ? `Successfully processed ${succeeded} report${succeeded === 1 ? "" : "s"} (${action}).`
          : `Processed ${succeeded} report(s); ${failedIds.size} failed and remain selected.`,
    });
    setIsBulkProcessing(false);
  };

  const handleToggleSelectAll = () => {
    const allSelected = paginatedItems.length > 0 && paginatedItems.every((i) => selectedIds.has(i.id));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      paginatedItems.forEach((item) => (allSelected ? next.delete(item.id) : next.add(item.id)));
      return next;
    });
  };

  const handleToggleSelectRow = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <section className="admin-moderation">
      <div className="moderation-header">
        <h2 className="title">Content Moderation Dashboard</h2>
        <p className="subtitle">
          Review reported course materials, filter by category and date, and resolve reports.
        </p>
      </div>

      {resolveReport.error ? (
        <p role="alert" className="empty">{resolveReport.error.message}</p>
      ) : null}

      {feedback ? (
        <div className={`action-feedback-banner ${feedback.type}`} role="status">
          <span>{feedback.message}</span>
          <button type="button" className="feedback-dismiss" onClick={() => setFeedback(null)} aria-label="Dismiss message">
            ×
          </button>
        </div>
      ) : null}

      <QueryStateProvider
        query={queueQuery}
        loadingComponent={<p className="loading">Loading flagged content...</p>}
        emptyComponent={<p className="empty">No flagged items at the moment.</p>}
        renderData={() => (
          <>
            <ModerationFilters
              filters={filters}
              reasons={availableReasons}
              onChange={handleFilterChange}
              onReset={handleResetFilters}
            />
            <ModerationTable
              items={paginatedItems}
              selectedIds={selectedIds}
              activeReportId={activeReport?.id ?? null}
              pendingId={pendingId}
              isBulkProcessing={isBulkProcessing}
              onToggleSelectAll={handleToggleSelectAll}
              onToggleSelectRow={handleToggleSelectRow}
              onSelectReport={setActiveReport}
              onResolve={handleResolve}
              onBulkAction={handleBulkAction}
              onClearSelection={() => setSelectedIds(new Set())}
              onResetFilters={handleResetFilters}
            />
            {totalPages > 1 ? (
              <Pagination page={currentPage} totalPages={totalPages} onPageChange={setPage} />
            ) : null}
            <ReportDetailPanel
              report={activeReport}
              isPending={Boolean(activeReport && pendingId === activeReport.id)}
              onResolve={handleResolve}
              onClose={() => setActiveReport(null)}
            />
          </>
        )}
      />
    </section>
  );
}

export default ModerationDashboard;
