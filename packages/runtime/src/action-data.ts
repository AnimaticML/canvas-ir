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
  ancestors.add(value);
  const valid = Object.values(value).every((child: unknown) => dataTree(child, ancestors));
  ancestors.delete(value);
  return valid;
}

/** Capture an action as an independent tree of structured-cloned JSON data. */
export function captureIntent<Intent>(intent: Intent): { intent: Intent } | undefined {
  try {
    const copy = structuredClone(intent);
    return dataTree(copy, new Set()) ? { intent: copy } : undefined;
  } catch {
    return undefined;
  }
}
