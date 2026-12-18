"use client";

import React from "react";
import { FaBan, FaFilter, FaTimes } from "react-icons/fa";

export default function ModerationTable({
  items,
  selectedIds,
  activeReportId,
  pendingId,
  isBulkProcessing,
  onToggleSelectAll,
  onToggleSelectRow,
  onSelectReport,
  onResolve,
  onBulkAction,
  onClearSelection,
  onResetFilters,
}) {
  const allSelected =
    items.length > 0 && items.every((item) => selectedIds.has(item.id));

  return (
    <>
      {selectedIds.size > 0 ? (
        <div className="bulk-action-bar" role="toolbar" aria-label="Bulk actions toolbar">
          <div className="bulk-info">
            <span className="selected-count-badge">{selectedIds.size}</span>
            <span>report{selectedIds.size === 1 ? "" : "s"} selected</span>
          </div>

          <div className="bulk-buttons">
            <button
              type="button"
              className="bulk-btn delist-btn"
              disabled={isBulkProcessing}
              onClick={() => onBulkAction("delist")}
            >
              <FaBan aria-hidden="true" /> Delist Selected
            </button>

            <button
              type="button"
              className="bulk-btn dismiss-btn"
              disabled={isBulkProcessing}
              onClick={() => onBulkAction("dismiss")}
            >
              <FaTimes aria-hidden="true" /> Dismiss Selected
            </button>

            <button
              type="button"
              className="bulk-btn cancel-btn"
              disabled={isBulkProcessing}
              onClick={onClearSelection}
            >
              Clear Selection
            </button>
          </div>
        </div>
      ) : null}

      {items.length === 0 ? (
        <div className="empty-state">
          <FaFilter className="empty-icon" aria-hidden="true" />
          <p className="empty">No reports match the current filter criteria.</p>
          {onResetFilters ? (
            <button
              type="button"
              className="clear-filters-btn"
              onClick={onResetFilters}
            >
              Reset Filters
            </button>
          ) : null}
        </div>
      ) : (
        <div className="table-responsive">
          <table
            className="mod-table"
            data-testid="moderation-queue"
            aria-label="Moderation reports table"
          >
            <thead>
              <tr>
                <th style={{ width: "40px" }}>
                  <input
                    type="checkbox"
                    checked={allSelected}
                    onChange={onToggleSelectAll}
                    aria-label="Select all reports on current page"
                  />
                </th>
                <th>Material</th>
                <th>Reason</th>
                <th>Details</th>
                <th>Reporter</th>
                <th>Reported</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => {
                const isSelected = selectedIds.has(item.id);
                const isActive = activeReportId === item.id;
                const isPending = pendingId === item.id || isBulkProcessing;

                return (
                  <tr
                    key={item.id}
                    data-testid="moderation-report"
                    className={
                      isSelected || isActive ? "row-selected" : undefined
                    }
                  >
                    <td>
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => onToggleSelectRow(item.id)}
                        aria-label={`Select report ${item.id}`}
                      />
                    </td>
                    <td>
                      <button
                        type="button"
                        className="item-title"
                        style={{
                          background: "none",
                          border: "none",
                          padding: 0,
                          textAlign: "left",
                          cursor: "pointer",
                        }}
                        onClick={() => onSelectReport(item)}
                      >
                        {item.materialTitle || item.materialId}
                      </button>
                    </td>
                    <td>
                      <span className="reason-pill">{item.reason}</span>
                    </td>
                    <td>{item.description || "—"}</td>
                    <td>{item.reporterAddress || "Anonymous"}</td>
                    <td className="date-cell">
                      {item.createdAt
                        ? new Date(item.createdAt).toLocaleDateString(undefined, {
                            month: "short",
                            day: "numeric",
                            year: "numeric",
                          })
                        : "—"}
                    </td>
                    <td className="action-cell">
                      <button
                        type="button"
                        className="action-btn suspend"
                        onClick={() => onSelectReport(item)}
                      >
                        Inspect
                      </button>
                      <button
                        type="button"
                        className="action-btn deny"
                        disabled={isPending}
                        onClick={() => onResolve(item.id, "delist")}
                      >
                        Delist
                      </button>
                      <button
                        type="button"
                        className="action-btn approve"
                        disabled={isPending}
                        onClick={() => onResolve(item.id, "dismiss")}
                      >
                        Dismiss
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
