import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import { useBulkReview } from "../useBulkReview";
import {
  parseCsv,
  parseStructuredFile,
  toImportRecord,
  splitList,
  joinList,
} from "../bulkReviewUtils";

function createMockFile(content, name, type = "application/json") {
  return {
    name,
    type,
    text: async () => content,
  };
}

describe("bulkReviewUtils", () => {
  it("parses CSV with BOM, quoted commas, and escaped quotes", () => {
    const csv = '\uFEFFtitle,price,description\n"Calculus, Vol 1",19.5,"Includes ""limits"" & derivatives"\nPhysics,0,Basics';
    const rows = parseCsv(csv);
    expect(rows).toEqual([
      {
        title: "Calculus, Vol 1",
        price: "19.5",
        description: 'Includes "limits" & derivatives',
      },
      {
        title: "Physics",
        price: "0",
        description: "Basics",
      },
    ]);
  });

  it("parses JSON arrays and wrapped records/items/materials objects", () => {
    expect(parseStructuredFile('[{"title":"A"}]', "a.json")).toEqual([{ title: "A" }]);
    expect(parseStructuredFile('{"records":[{"title":"B"}]}', "b.json")).toEqual([{ title: "B" }]);
    expect(parseStructuredFile('{"items":[{"title":"C"}]}', "c.json")).toEqual([{ title: "C" }]);
    expect(parseStructuredFile('{"materials":[{"title":"D"}]}', "d.json")).toEqual([{ title: "D" }]);
    expect(() => parseStructuredFile('{"unknown":[]}', "bad.json")).toThrow(
      /JSON file must contain/
    );
  });

  it("converts normalized rows into import records cleanly", () => {
    expect(splitList("one, two\nthree")).toEqual(["one", "two", "three"]);
    expect(joinList(["a", "b"])).toBe("a\nb");

    const record = toImportRecord({
      title: "  Linear Algebra  ",
      storageKey: "  ipfs://cid123  ",
      description: "  Notes  ",
      shortSummary: "  Quick intro ",
      price: "12.5",
      visibility: "public",
      category: "math",
      subject: "",
      level: "undergraduate",
      usageRights: "",
      coverImageUrl: "",
      thumbnailUrl: "",
      learningOutcomesText: "Matrices\nVectors",
      tableOfContentsText: "Ch 1, Ch 2",
      sampleNotesText: "",
    });

    expect(record).toEqual({
      title: "Linear Algebra",
      storageKey: "ipfs://cid123",
      description: "Notes",
      shortSummary: "Quick intro",
      price: 12.5,
      visibility: "public",
      category: "math",
      subject: undefined,
      level: "undergraduate",
      usageRights: undefined,
      coverImageUrl: undefined,
      thumbnailUrl: undefined,
      learningOutcomes: ["Matrices", "Vectors"],
      tableOfContents: ["Ch 1", "Ch 2"],
      sampleNotes: [],
    });
  });
});

describe("useBulkReview hook", () => {
  const user = { walletAddress: "GCREATOR123", email: "creator@example.com" };
  let fetchMock;

  beforeEach(() => {
    window.localStorage.clear();
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    window.localStorage.clear();
  });

  it("starts empty and restores a saved draft from localStorage", async () => {
    const storageKey = "scholarmarket.bulk-import-draft:gcreator123";
    window.localStorage.setItem(
      storageKey,
      JSON.stringify({
        fileName: "draft.csv",
        rows: [{ id: "row-1", title: "Saved Note", storageKey: "ipfs://1", description: "", shortSummary: "", price: "10", visibility: "private", category: "", subject: "", level: "", usageRights: "", coverImageUrl: "", thumbnailUrl: "", learningOutcomesText: "", tableOfContentsText: "", sampleNotesText: "" }],
      })
    );

    const { result } = renderHook(() => useBulkReview(user));

    await waitFor(() => {
      expect(result.current.status).toBe("draft");
    });
    expect(result.current.fileName).toBe("draft.csv");
    expect(result.current.rows).toHaveLength(1);
    expect(result.current.emptyState).toBe(false);
  });

  it("parses uploaded JSON file, validates rows, tracks invalid rows, and allows inline edits", async () => {
    fetchMock.mockResolvedValueOnce({
      ok: false,
      json: async () => ({
        valid: 1,
        invalidRows: [
          { row: 2, errors: [{ field: "storageKey", message: "Storage key is required" }] },
        ],
      }),
    });

    const { result } = renderHook(() => useBulkReview(user));
    const file = createMockFile(
      JSON.stringify([
        { title: "Valid Course", storageKey: "ipfs://ok", price: 10 },
        { title: "Missing File", price: 5 },
      ]),
      "courses.json"
    );

    await act(async () => {
      await result.current.handleFile({ target: { files: [file] } });
    });

    expect(result.current.fileName).toBe("courses.json");
    expect(result.current.rows).toHaveLength(2);
    expect(result.current.status).toBe("needs-attention");
    expect(result.current.validRowCount).toBe(1);
    expect(result.current.invalidRowCount).toBe(1);
    expect(result.current.getRowErrors(2)).toEqual([
      { field: "storageKey", message: "Storage key is required" },
    ]);
    expect(result.current.error).toContain("1 row(s) need attention");

    // Inline edit marks status dirty
    const secondRowId = result.current.rows[1].id;
    act(() => {
      result.current.updateRow(secondRowId, "storageKey", "ipfs://fixed");
    });
    expect(result.current.rows[1].storageKey).toBe("ipfs://fixed");
    expect(result.current.status).toBe("dirty");

    // Save draft persists to localStorage
    act(() => {
      result.current.saveDraft();
    });
    expect(result.current.status).toBe("draft");
    expect(result.current.success).toBe("Draft saved locally.");
    expect(window.localStorage.getItem(result.current.storageKey)).toContain("ipfs://fixed");
  });

  it("publishes only valid rows and clears the saved draft on success", async () => {
    // 1. Initial upload dryRun validation
    fetchMock.mockResolvedValueOnce({
      ok: false,
      json: async () => ({
        valid: 1,
        invalidRows: [{ row: 2, errors: [{ field: "title", message: "Required" }] }],
      }),
    });
    // 2. Pre-publish silent dryRun validation
    fetchMock.mockResolvedValueOnce({
      ok: false,
      json: async () => ({
        valid: 1,
        invalidRows: [{ row: 2, errors: [{ field: "title", message: "Required" }] }],
      }),
    });
    // 3. Actual publish call
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ imported: 1 }),
    });

    const { result } = renderHook(() => useBulkReview(user));
    const file = createMockFile(
      "title,storageKey,price\nGood Course,ipfs://good,20\n,ipfs://bad,10",
      "import.csv",
      "text/csv"
    );

    await act(async () => {
      await result.current.handleFile({ target: { files: [file] } });
    });

    act(() => {
      result.current.saveDraft();
    });
    expect(window.localStorage.getItem(result.current.storageKey)).not.toBeNull();

    await act(async () => {
      await result.current.publishValidRows();
    });

    expect(result.current.status).toBe("published");
    expect(result.current.success).toContain("1 row(s) published. 1 invalid row(s) were skipped.");
    expect(window.localStorage.getItem(result.current.storageKey)).toBeNull();

    // Verify publish payload only included the 1 valid row and dryRun: false
    const publishCall = fetchMock.mock.calls[2];
    const payload = JSON.parse(publishCall[1].body);
    expect(payload.dryRun).toBe(false);
    expect(payload.records).toHaveLength(1);
    expect(payload.records[0].title).toBe("Good Course");
  });

  it("sets an error when attempting to publish with no valid rows", async () => {
    fetchMock.mockResolvedValueOnce({
      ok: false,
      json: async () => ({
        valid: 0,
        invalidRows: [{ row: 1, errors: [{ field: "title", message: "Required" }] }],
      }),
    });
    fetchMock.mockResolvedValueOnce({
      ok: false,
      json: async () => ({
        valid: 0,
        invalidRows: [{ row: 1, errors: [{ field: "title", message: "Required" }] }],
      }),
    });

    const { result } = renderHook(() => useBulkReview(user));
    const file = createMockFile('[{"title":""}]', "invalid.json");

    await act(async () => {
      await result.current.handleFile({ target: { files: [file] } });
    });

    await act(async () => {
      await result.current.publishValidRows();
    });

    expect(result.current.error).toBe("There are no valid rows to publish.");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("handles file parsing errors gracefully", async () => {
    const { result } = renderHook(() => useBulkReview(user));
    const badFile = createMockFile("not valid json", "broken.json");

    await act(async () => {
      await result.current.handleFile({ target: { files: [badFile] } });
    });

    expect(result.current.status).toBe("error");
    expect(result.current.rows).toEqual([]);
    expect(result.current.error).toBeTruthy();
  });
});
