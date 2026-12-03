function dataTree(value: unknown, ancestors: Set<object>): boolean {
  switch (typeof value) {
    case "number":
      return Number.isFinite(value);
    case "boolean":
    case "string":
      return true;
    case "object":
      return value === null || containerTree(value, ancestors);
    default:
      return false;
  }
}

function containerTree(value: object, ancestors: Set<object>): boolean {
  if (
    ancestors.has(value) ||
    (!Array.isArray(value) && Object.getPrototypeOf(value) !== Object.prototype)
  ) {
    return false;
  }
  if (Array.isArray(value) && !denseArray(value)) {
    return false;
  }
  ancestors.add(value);
  const valid = Object.values(value).every((child: unknown) => dataTree(child, ancestors));
  ancestors.delete(value);
  return valid;
}

function denseArray(value: readonly unknown[]): boolean {
  const keys = Object.keys(value);
  return keys.length === value.length && keys.every((key, index) => key === String(index));
}

/** Capture the same JSON value that a saved command trace would replay. */
export function captureIntent<Intent>(intent: Intent): { intent: Intent } | undefined {
  try {
    const copy = structuredClone(intent);
    if (!dataTree(copy, new Set())) {
      return undefined;
    }
    return { intent: JSON.parse(JSON.stringify(copy)) as Intent };
  } catch {
    return undefined;
  }
}
