"use client";

import React from "react";
import { FaSearch } from "react-icons/fa";

export const DEFAULT_REASONS = [
  "Copyright violation",
  "Inappropriate content",
  "Harassment",
  "Spam / Advertising",
  "Spam",
  "Fraud / Scam",
  "Low Quality / Misleading",
];

export default function ModerationFilters({
  filters,
  reasons = DEFAULT_REASONS,
  onChange,
  onReset,
}) {
  const hasActiveFilters =
    filters.status !== "all" ||
    filters.reason !== "all" ||
    filters.date !== "all" ||
    Boolean(filters.search);

  return (
    <div className="mod-filters-panel" role="search" aria-label="Moderation filters">
      <div className="filter-group">
        <label htmlFor="filter-status">Status</label>
        <select
          id="filter-status"
          value={filters.status}
          onChange={(e) => onChange({ status: e.target.value })}
          className="filter-select"
        >
          <option value="all">All Statuses</option>
          <option value="pending_review">Pending Review</option>
          <option value="actioned">Actioned</option>
          <option value="dismissed">Dismissed</option>
        </select>
      </div>

      <div className="filter-group">
        <label htmlFor="filter-reason">Reason</label>
        <select
          id="filter-reason"
          value={filters.reason}
          onChange={(e) => onChange({ reason: e.target.value })}
          className="filter-select"
        >
          <option value="all">All Reasons</option>
          {reasons.map((reason) => (
            <option key={reason} value={reason}>
              {reason}
            </option>
          ))}
        </select>
      </div>

      <div className="filter-group">
        <label htmlFor="filter-date">Date Range</label>
        <select
          id="filter-date"
          value={filters.date}
          onChange={(e) => onChange({ date: e.target.value })}
          className="filter-select"
        >
          <option value="all">All Time</option>
          <option value="today">Today</option>
          <option value="7d">Past 7 Days</option>
          <option value="30d">Past 30 Days</option>
        </select>
      </div>

      <div className="filter-group search-group">
        <label htmlFor="filter-search">Search</label>
        <div className="search-input-wrapper">
          <FaSearch className="search-icon" aria-hidden="true" />
          <input
            id="filter-search"
            type="text"
            placeholder="Title or reporter..."
            value={filters.search}
            onChange={(e) => onChange({ search: e.target.value })}
            className="filter-search-input"
          />
        </div>
      </div>

      {hasActiveFilters && onReset ? (
        <button type="button" className="clear-filters-btn" onClick={onReset}>
          Reset Filters
        </button>
      ) : null}
    </div>
  );
}
