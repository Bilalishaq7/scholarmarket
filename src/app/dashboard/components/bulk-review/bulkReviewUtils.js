export function splitList(value) {
  if (Array.isArray(value)) return value;
  if (!value) return [];
  return String(value)
    .split(/\r?\n|,/g)
    .map((item) => item.trim())
    .filter(Boolean);
}

export function joinList(value) {
  if (Array.isArray(value)) return value.join("\n");
  return value ? String(value) : "";
}

export function parseCsv(text) {
  const lines = String(text || "")
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0);

  if (lines.length === 0) return [];

  const rows = [];
  const headers = [];

  const parseLine = (line) => {
    const cells = [];
    let current = "";
    let inQuotes = false;

    for (let index = 0; index < line.length; index += 1) {
      const char = line[index];
      const next = line[index + 1];
      if (char === '"' && inQuotes && next === '"') {
        current += '"';
        index += 1;
        continue;
      }
      if (char === '"') {
        inQuotes = !inQuotes;
        continue;
      }
      if (char === "," && !inQuotes) {
        cells.push(current.trim());
        current = "";
        continue;
      }
      current += char;
    }

    cells.push(current.trim());
    return cells;
  };

  headers.push(...parseLine(lines[0]).map((header) => header.trim()));

  for (const line of lines.slice(1)) {
    const values = parseLine(line);
    const row = {};
    headers.forEach((header, index) => {
      row[header] = values[index] ?? "";
    });
    rows.push(row);
  }

  return rows;
}

export function normalizeRow(record, index) {
  return {
    id: `${Date.now()}-${index + 1}-${Math.random().toString(36).slice(2, 8)}`,
    title: record.title || "",
    storageKey: record.storageKey || record.fileUrl || "",
    description: record.description || "",
    shortSummary: record.shortSummary || "",
    price: record.price === undefined || record.price === null ? "" : String(record.price),
    visibility: record.visibility || "private",
    category: record.category || "",
    subject: record.subject || "",
    level: record.level || "",
    usageRights: record.usageRights || "",
    coverImageUrl: record.coverImageUrl || "",
    thumbnailUrl: record.thumbnailUrl || "",
    learningOutcomesText: joinList(record.learningOutcomes),
    tableOfContentsText: joinList(record.tableOfContents),
    sampleNotesText: joinList(record.sampleNotes),
  };
}

export function parseStructuredFile(text, fileName) {
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".csv")) {
    return parseCsv(text);
  }

  const parsed = JSON.parse(text);
  if (Array.isArray(parsed)) {
    return parsed;
  }

  if (Array.isArray(parsed.records)) {
    return parsed.records;
  }

  if (Array.isArray(parsed.items)) {
    return parsed.items;
  }

  if (Array.isArray(parsed.materials)) {
    return parsed.materials;
  }

  throw new Error("JSON file must contain an array, records array, items array, or materials array.");
}

export function toImportRecord(row) {
  return {
    title: row.title.trim(),
    storageKey: row.storageKey.trim(),
    description: row.description.trim(),
    shortSummary: row.shortSummary.trim(),
    price: row.price === "" ? 0 : Number(row.price),
    visibility: row.visibility.trim() || "private",
    category: row.category.trim() || undefined,
    subject: row.subject.trim() || undefined,
    level: row.level.trim() || undefined,
    usageRights: row.usageRights.trim() || undefined,
    coverImageUrl: row.coverImageUrl.trim() || undefined,
    thumbnailUrl: row.thumbnailUrl.trim() || undefined,
    learningOutcomes: splitList(row.learningOutcomesText),
    tableOfContents: splitList(row.tableOfContentsText),
    sampleNotes: splitList(row.sampleNotesText),
  };
}

export function safeJson(value, fallback = null) {
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}
