import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import ModerationDashboard from "../page";

const mockUseModerationQueue = vi.fn();
const mockMutate = vi.fn();
const mockMutateAsync = vi.fn();

vi.mock("@/hooks/api/useModeration", () => ({
  useModerationQueue: () => mockUseModerationQueue(),
  useResolveReport: () => ({
    mutate: mockMutate,
    mutateAsync: mockMutateAsync,
    isPending: false,
    variables: null,
    error: null,
  }),
}));

const SAMPLE_ITEMS = [
  {
    id: "rep-1",
    materialId: "mat-1",
    materialTitle: "Cell Biology Revision Notes",
    reason: "Copyright violation",
    description: "Scanned pages from a published textbook.",
    reporterAddress: "GAE2ELEARNERWALLET",
    status: "pending_review",
    createdAt: new Date().toISOString(),
  },
  {
    id: "rep-2",
    materialId: "mat-2",
    materialTitle: "Calculus Formula Sheet",
    reason: "Spam",
    description: "Contains promotional links.",
    reporterAddress: "GAE2EOTHERWALLET",
    status: "pending_review",
    createdAt: new Date().toISOString(),
  },
];

describe("Admin ModerationDashboard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockMutateAsync.mockResolvedValue({ success: true });
    mockUseModerationQueue.mockReturnValue({
      data: { items: SAMPLE_ITEMS },
      isLoading: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    });
  });

  it("renders access denied when queue returns 401 or 403", () => {
    mockUseModerationQueue.mockReturnValue({
      data: null,
      isLoading: false,
      isError: true,
      error: { status: 403, message: "Forbidden" },
      refetch: vi.fn(),
    });

    render(<ModerationDashboard />);

    expect(screen.getByTestId("moderation-access-denied")).toBeInTheDocument();
    expect(screen.queryByTestId("moderation-queue")).not.toBeInTheDocument();
  });

  it("renders empty state when there are no flagged items", () => {
    mockUseModerationQueue.mockReturnValue({
      data: { items: [] },
      isLoading: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    });

    render(<ModerationDashboard />);

    expect(screen.getByText("No flagged items at the moment.")).toBeInTheDocument();
  });

  it("renders moderation queue and supports filtering by reason and search", () => {
    render(<ModerationDashboard />);

    expect(screen.getByTestId("moderation-queue")).toBeInTheDocument();
    expect(screen.getAllByTestId("moderation-report")).toHaveLength(2);

    fireEvent.change(screen.getByLabelText("Reason"), {
      target: { value: "Copyright violation" },
    });
    expect(screen.getAllByTestId("moderation-report")).toHaveLength(1);
    expect(screen.getByText("Cell Biology Revision Notes")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Reset Filters" }));
    expect(screen.getAllByTestId("moderation-report")).toHaveLength(2);

    fireEvent.change(screen.getByLabelText("Search"), {
      target: { value: "Calculus" },
    });
    expect(screen.getAllByTestId("moderation-report")).toHaveLength(1);
    expect(screen.getByText("Calculus Formula Sheet")).toBeInTheDocument();
  });

  it("opens ReportDetailPanel when inspecting a report and resolves with notes", () => {
    render(<ModerationDashboard />);

    const inspectButtons = screen.getAllByRole("button", { name: "Inspect" });
    fireEvent.click(inspectButtons[0]);

    const panel = screen.getByTestId("report-detail-panel");
    expect(panel).toBeInTheDocument();
    expect(panel).toHaveTextContent("Scanned pages from a published textbook.");

    fireEvent.change(screen.getByLabelText(/Moderator Notes/i), {
      target: { value: "Confirmed DMCA claim" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Delist Material" }));

    expect(mockMutate).toHaveBeenCalledWith(
      { reportId: "rep-1", action: "delist", notes: "Confirmed DMCA claim" },
      expect.any(Object)
    );
  });

  it("calls resolveReport when clicking row Delist and supports bulk dismiss", async () => {
    render(<ModerationDashboard />);

    const delistButtons = screen.getAllByRole("button", { name: "Delist" });
    fireEvent.click(delistButtons[0]);
    expect(mockMutate).toHaveBeenCalledWith(
      { reportId: "rep-1", action: "delist", notes: undefined },
      expect.any(Object)
    );

    fireEvent.click(screen.getByLabelText("Select all reports on current page"));
    fireEvent.click(screen.getByRole("button", { name: /Dismiss Selected/i }));

    await waitFor(() => {
      expect(mockMutateAsync).toHaveBeenCalledTimes(2);
    });
    expect(mockMutateAsync).toHaveBeenCalledWith({ reportId: "rep-1", action: "dismiss" });
    expect(mockMutateAsync).toHaveBeenCalledWith({ reportId: "rep-2", action: "dismiss" });
  });
});
