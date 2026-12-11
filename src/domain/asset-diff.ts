export interface AssetDiffResult {
  hasChanges: boolean;
  changedFields: string[];
  before: Record<string, unknown>;
  after: Record<string, unknown>;
}

const NUMERIC_FIELDS = new Set(["acquisitionCost", "residualValue", "usefulLifeYears"]);
const DATE_FIELDS = new Set(["acquisitionDate", "disposedAt"]);

function normalizeValue(key: string, value: unknown): unknown {
  if (value === undefined || value === null || value === "") {
    return null;
  }

  if (DATE_FIELDS.has(key)) {
    if (value instanceof Date) {
      return value.toISOString().slice(0, 10);
    }
    if (typeof value === "string") {
      const m = /^(\d{4}-\d{2}-\d{2})/.exec(value.trim());
      if (m) return m[1];
      const parsed = new Date(value);
      if (!Number.isNaN(parsed.getTime())) {
        return parsed.toISOString().slice(0, 10);
      }
    }
  }

  if (NUMERIC_FIELDS.has(key)) {
    const num = typeof value === "number" ? value : Number(String(value));
    if (Number.isFinite(num)) {
      return num;
    }
  }

  if (typeof value === "string") {
    return value.trim();
  }

  return value;
}

export function computeAssetDiff(
  beforeRaw: Record<string, unknown>,
  afterRaw: Record<string, unknown>
): AssetDiffResult {
  const changedFields: string[] = [];
  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};

  for (const key of Object.keys(afterRaw)) {
    if (afterRaw[key] === undefined) continue;
    const normBefore = normalizeValue(key, beforeRaw[key]);
    const normAfter = normalizeValue(key, afterRaw[key]);

    if (JSON.stringify(normBefore) !== JSON.stringify(normAfter)) {
      changedFields.push(key);
      before[key] = normBefore;
      after[key] = normAfter;
    }
  }

  return {
    hasChanges: changedFields.length > 0,
    changedFields,
    before,
    after,
  };
}
