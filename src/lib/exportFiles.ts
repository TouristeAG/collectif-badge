/*
 * File helpers shared by the badge editor and the cloakroom cards: naming, saving, and turning
 * a rendered card into PNG/JPG/SVG.
 */
import { toJpeg, toPng, toSvg } from "html-to-image";

/** Export size of one card side, ISO ID-1 (85.6 × 54 mm). */
export const EXPORT_CARD_WIDTH = 1712;
export const EXPORT_CARD_HEIGHT = Math.round((EXPORT_CARD_WIDTH * 54) / 85.6);

export function sanitizeFileName(value: string | undefined | null): string {
  const safe = (value ?? "")
    .trim()
    .replace(/[\\/:*?"<>|]/g, "-")
    .replace(/\s+/g, "_");
  return safe || "badge";
}

export function allocUniqueExportStem(base: string, used: Set<string>): string {
  let name = base;
  let n = 2;
  while (used.has(name)) {
    name = `${base}_${n}`;
    n += 1;
  }
  used.add(name);
  return name;
}

export function stripDataUrlPrefix(dataUrl: string): string {
  return dataUrl.replace(/^data:.*?;base64,/, "");
}

export function triggerBrowserDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.rel = "noopener";
  anchor.target = "_self";
  document.body.appendChild(anchor);
  anchor.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, view: window }));
  document.body.removeChild(anchor);
  // Fallback for browsers that ignore `download` on blob URLs in this context.
  if (typeof anchor.download !== "string" || anchor.download.length === 0) {
    window.open(url, "_blank", "noopener");
  }
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function createRuntimeUUID(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  // RFC4122 v4-compatible formatting.
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0"));
  return [
    hex.slice(0, 4).join(""),
    hex.slice(4, 6).join(""),
    hex.slice(6, 8).join(""),
    hex.slice(8, 10).join(""),
    hex.slice(10, 16).join(""),
  ].join("-");
}


export function dataUrlToBytes(dataUrl: string): Uint8Array {
  const binary = atob(stripDataUrlPrefix(dataUrl));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Saves through the desktop save dialog, or downloads in a plain browser. */
export async function saveBlob(
  blob: Blob,
  fileName: string,
  filters: Array<{ name: string; extensions: string[] }>,
  openAfterSave = false
): Promise<void> {
  const electronApi = window.electronAPI;
  if (electronApi?.saveBinaryFile) {
    const dataBytes = new Uint8Array(await blob.arrayBuffer());
    await electronApi.saveBinaryFile({ defaultFileName: fileName, filters, dataBytes, openAfterSave });
    return;
  }
  triggerBrowserDownload(blob, fileName);
}

/** Waits for fonts and two frames, so a state change is painted before a capture. */
export async function waitRenderSettled(): Promise<void> {
  if (document.fonts?.ready) await document.fonts.ready;
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
}

/** Renders one export-sized card node to a data URL. */
export function captureCardNode(
  node: HTMLElement,
  format: "png" | "jpg" | "svg",
  backgroundColor: string
): Promise<string> {
  const options = {
    // html-to-image appends ?t= to every URL; that invalidates blob: object URLs.
    cacheBust: false,
    width: EXPORT_CARD_WIDTH,
    height: EXPORT_CARD_HEIGHT,
    pixelRatio: 2,
    backgroundColor,
    // In a plain browser, html-to-image's font introspection can throw on some @font-face rules.
    skipFonts: !window.electronAPI,
  };
  if (format === "png") return toPng(node, options);
  if (format === "jpg") return toJpeg(node, { ...options, quality: 0.96 });
  return toSvg(node, options);
}
