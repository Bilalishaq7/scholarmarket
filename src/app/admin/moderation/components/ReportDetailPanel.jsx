"use client";

import React, { useState } from "react";
import { FaTimes } from "react-icons/fa";

export default function ReportDetailPanel({
  report,
  isPending,
  onResolve,
  onClose,
}) {
  const [notes, setNotes] = useState("");

  if (!report) return null;

  const handleAction = (action) => {
    onResolve(report.id, action, notes.trim() || undefined);
    setNotes("");
  };

  return (
    <aside
      className="modal-content"
      data-testid="report-detail-panel"
      role="region"
      aria-label="Report details"
      style={{ maxWidth: "100%", marginTop: "1.5rem" }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          marginBottom: "1rem",
        }}
      >
        <h3 className="modal-title" style={{ marginBottom: 0 }}>
          Report Details
        </h3>
        <button
          type="button"
          className="feedback-dismiss"
          onClick={onClose}
          aria-label="Close report details"
        >
          <FaTimes aria-hidden="true" />
        </button>
      </div>

      <dl
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
          gap: "0.75rem 1.25rem",
          marginBottom: "1.25rem",
        }}
      >
        <div>
          <dt className="modal-label">Material</dt>
          <dd className="item-title">{report.materialTitle || report.materialId}</dd>
        </div>
        <div>
          <dt className="modal-label">Material ID</dt>
          <dd className="item-id-cell">{report.materialId}</dd>
        </div>
        <div>
          <dt className="modal-label">Reason</dt>
          <dd>
            <span className="reason-pill">{report.reason}</span>
          </dd>
        </div>
        <div>
          <dt className="modal-label">Status</dt>
          <dd>
            <span className={`status-badge status-${report.status || "pending"}`}>
              {report.status || "pending_review"}
            </span>
          </dd>
        </div>
        <div>
          <dt className="modal-label">Reporter</dt>
          <dd className="item-id-cell">{report.reporterAddress || "Anonymous"}</dd>
        </div>
        <div>
          <dt className="modal-label">Submitted</dt>
          <dd className="date-cell">
            {report.createdAt ? new Date(report.createdAt).toLocaleString() : "—"}
          </dd>
        </div>
      </dl>

      <div className="modal-form-group">
        <span className="modal-label">Reporter Description</span>
        <p className="modal-description" style={{ marginBottom: 0 }}>
          {report.description || "No additional details provided."}
        </p>
      </div>

      <div className="modal-form-group">
        <label htmlFor="moderation-notes" className="modal-label">
          Moderator Notes (optional)
        </label>
        <textarea
          id="moderation-notes"
          className="delist-textarea"
          rows={3}
          placeholder="Add audit notes for this moderation decision..."
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
      </div>

      <div className="modal-actions">
        <button
          type="button"
          className="btn btn-secondary"
          disabled={isPending}
          onClick={() => handleAction("dismiss")}
        >
          Dismiss Report
        </button>
        <button
          type="button"
          className="btn btn-danger"
          disabled={isPending}
          onClick={() => handleAction("delist")}
        >
          Delist Material
        </button>
      </div>
    </aside>
  );
}
