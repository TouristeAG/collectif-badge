import { useCallback, useEffect, useState } from "react";
import type { PrinterListResult } from "../types";

/** Asks the desktop process which printers it can reach. Never throws: a failure is a result. */
async function fetchPrinters(includeVirtual: boolean): Promise<PrinterListResult> {
  const api = window.electronAPI;
  if (!api?.printerList) return { printers: [], usbAvailable: false, usbError: "unsupported" };
  try {
    return await api.printerList({ includeVirtual });
  } catch (error) {
    return { printers: [], usbAvailable: false, usbError: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * Printers currently reachable. `printers` is null while a search is running.
 * `usbError === "unsupported"` means this build has no printing at all.
 */
export function usePrinterList(includeVirtual: boolean): { printers: PrinterListResult | null; refresh: () => void } {
  const [state, setState] = useState<{ key: boolean; result: PrinterListResult } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void fetchPrinters(includeVirtual).then((result) => {
      if (!cancelled) setState({ key: includeVirtual, result });
    });
    return () => {
      cancelled = true;
    };
  }, [includeVirtual]);

  const refresh = useCallback(() => {
    setState(null);
    void fetchPrinters(includeVirtual).then((result) => setState({ key: includeVirtual, result }));
  }, [includeVirtual]);

  // A result fetched for the other setting is stale: report "searching" until the new one lands.
  return { printers: state && state.key === includeVirtual ? state.result : null, refresh };
}
