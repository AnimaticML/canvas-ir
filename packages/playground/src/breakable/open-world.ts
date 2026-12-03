/** Read the latest selected file. Reset and navigation cancel earlier reads. */
export function watchWorldFile(
  input: HTMLInputElement,
  open: (source: string) => void,
  onError: (message: string) => void,
): () => void {
  let version = 0;
  const read = async (file: File): Promise<void> => {
    const request = ++version;
    try {
      const source = await file.text();
      if (version === request) {
        open(source);
      }
    } catch (error) {
      if (version === request) {
        onError(error instanceof Error ? error.message : String(error));
      }
    }
  };
  input.addEventListener("change", () => {
    const file = input.files?.[0];
    input.value = "";
    if (file) {
      void read(file);
    }
  });
  return () => {
    version += 1;
  };
}
