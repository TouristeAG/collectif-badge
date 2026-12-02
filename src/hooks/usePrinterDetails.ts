import { useEffect, useState } from "react";
import type { PrinterDetails } from "../types";

export type PrinterDetailsState =
  | { status: "loading" }
  | { status: "ready"; details: PrinterDetails }
  | { status: "error"; message: string }
  /** No printer selected, or this build cannot ask. */
  | { status: "none" };

/**
 * Who the selected printer is and how its ribbon stands.
 * Asked again whenever `printerId` or `refreshKey` changes; pass `enabled: false` to stop asking
 * (the USB link is busy while cards print).
 */
export function usePrinterDetails(printerId: string, refreshKey: unknown, enabled: boolean): PrinterDetailsState {
  const [state, setState] = useState<{ key: unknown; id: string; value: PrinterDetailsState } | null>(null);
  const canAsk = enabled && Boolean(printerId) && Boolean(window.electronAPI?.printerInfo);

  useEffect(() => {
    if (!canAsk) return;
    let cancelled = false;
    const done = (value: PrinterDetailsState) => {
      if (!cancelled) setState({ key: refreshKey, id: printerId, value });
    };
    window.electronAPI!.printerInfo!(printerId).then(
      (details) => done(details ? { status: "ready", details } : { status: "none" }),
      (error: unknown) =>
        done({
          status: "error",
          message: (error instanceof Error ? error.message : String(error)).replace(
            /^Error invoking remote method '[^']+': (Error: )?/,
            ""
          )
        })
    );
    return () => {
      cancelled = true;
    };
  }, [canAsk, printerId, refreshKey]);

  if (!canAsk) return { status: "none" };
  return state && state.id === printerId && state.key === refreshKey ? state.value : { status: "loading" };
}
