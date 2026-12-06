/** True when built as a self-contained hosted page with no server behind it. */
export const STANDALONE = import.meta.env.VITE_STANDALONE === "1";

/** Copy text; resolves false if the browser refuses the clipboard. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Save text as a file download. */
export function downloadText(fileName: string, text: string, type = "application/json") {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export const fileSlug = (name: string) => name.replace(/[^\w-]+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "building";
