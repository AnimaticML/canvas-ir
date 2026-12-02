export function saveWorldFile(id: string, source: string): void {
  const blob = new Blob([source], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  const name = id.replace(/[^a-zA-Z0-9_.-]+/g, "_");
  link.download = `${name}.world`;
  link.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}
