/**
 * Message of an error raised by the desktop process, without Electron's
 * "Error invoking remote method '<channel>': Error: " prefix.
 */
export function errorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error ?? "");
  return raw.replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/, "").trim();
}
