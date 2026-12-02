import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import i18n from "../i18n/config";
import { usePrinterDetails } from "../hooks/usePrinterDetails";
import { usePrinterList } from "../hooks/usePrinterList";
import { useSideTimer } from "../hooks/useSideTimer";
import { toEncodeOptions, toLayout, usePrintSettings } from "../lib/printSettings";
import type { PrinterStateCode, PrintJobSnapshot, PrintSides } from "../types";
import { Dialog } from "./Dialog";
import { PrintBatchTracker } from "./PrintBatchTracker";
import { Segmented, StatusPill } from "./SettingsKit";

type Props = {
  /** Cards to print, in order. The dialog only ever shows their rank, never who they are. */
  cards: Array<{ id: string }>;
  /** Renders both sides of one card as PNG. Called once per card, in order. */
  captureCard: (id: string) => Promise<{ front: Uint8Array; back: Uint8Array }>;
  /** Called once every card has been captured (or capture was abandoned). */
  onCaptureEnd?: () => void;
  onClose: () => void;
  /** Fixes the sides and hides the choice (the test card prints one side). */
  lockedSides?: PrintSides;
  title?: string;
};

type Phase = "ready" | "preparing" | "job";

/** States in which the printer cannot take a card until someone acts on it. */
const BLOCKING_STATES: PrinterStateCode[] = ["feederEmpty", "coverOpen", "noRibbon", "ribbonEnded", "error"];

function messageOf(error: unknown): string {
  // An image that fails to load rejects with a bare DOM event, which says nothing readable.
  if (typeof Event !== "undefined" && error instanceof Event) return i18n.t("print.dialog.captureFailed");
  const text = error instanceof Error ? error.message : String(error);
  // Electron prefixes IPC failures; keep what the desktop process actually said.
  return text.replace(/^Error invoking remote method '[^']+': (Error: )?/, "");
}

/** Guided printing: pick the sides, print the fronts, flip the stack, print the backs. */
export function PrintDialog({ cards, captureCard, onCaptureEnd, onClose, lockedSides, title }: Props) {
  const { t } = useTranslation();
  const api = window.electronAPI;
  const [settings] = usePrintSettings();

  const { printers, refresh: refreshPrinters } = usePrinterList(settings.virtualPrinter);
  const [chosenPrinterId, setPrinterId] = useState("");
  const [sides, setSides] = useState<PrintSides>(lockedSides ?? "both");
  const [phase, setPhase] = useState<Phase>("ready");
  const [prepared, setPrepared] = useState(0);
  const [snapshot, setSnapshot] = useState<PrintJobSnapshot | null>(null);
  const [localError, setLocalError] = useState("");
  const [savedLog, setSavedLog] = useState("");
  const [stopRequested, setStopRequested] = useState(false);

  const jobIdRef = useRef<string | null>(null);
  const abandonedRef = useRef(false);
  const { sideMs, observe } = useSideTimer();

  const showSnapshot = useCallback(
    (next: PrintJobSnapshot) => {
      observe(next);
      setSnapshot(next);
    },
    [observe]
  );

  useEffect(() => {
    if (!api?.printerOnJobChange) return;
    return api.printerOnJobChange((next) => {
      if (next.id === jobIdRef.current) showSnapshot(next);
    });
  }, [api, showSnapshot]);

  // Leaving the dialog must never leave a job behind in the desktop process.
  useEffect(() => {
    // Reset on (re)mount: React's development double-mount runs the cleanup once before use.
    abandonedRef.current = false;
    return () => {
      abandonedRef.current = true;
      const jobId = jobIdRef.current;
      if (jobId) void window.electronAPI?.printerDiscard?.(jobId);
    };
  }, []);

  const state = snapshot?.state ?? "idle";
  const busy = phase === "preparing" || (phase === "job" && (state === "printing" || state === "idle"));
  // Keep the user's choice while it is still plugged in; otherwise prefer a real printer and
  // fall back on the virtual one when it is the only choice.
  const selected =
    printers?.printers.find((p) => p.id === chosenPrinterId) ??
    printers?.printers.find((p) => p.kind === "usb") ??
    printers?.printers[0] ??
    null;
  const printerId = selected?.id ?? "";

  // Asked only on the first screen: once cards print, the USB link belongs to the job.
  const details = usePrinterDetails(printerId, printers, phase === "ready");

  const progress = useMemo(() => {
    const prints = (snapshot?.steps ?? []).filter((s) => s.type === "print");
    const done = prints.filter((s) => s.status === "done").length;
    const step = snapshot ? snapshot.steps[snapshot.current] : undefined;
    const rank = step && step.type === "print" ? cards.findIndex((c) => c.id === step.cardId) + 1 : 0;
    const side = step && step.type === "print" ? step.side : null;
    const backsLeft = prints.filter((s) => s.type === "print" && s.side === "back" && s.status !== "done").length;
    return { total: prints.length, done, rank, side, backsLeft };
  }, [snapshot, cards]);

  async function start() {
    if (!api?.printerCreateJob || !api.printerAddFace || !api.printerStart || !selected) return;
    setLocalError("");
    setSavedLog("");
    setPrepared(0);
    setStopRequested(false);
    setSnapshot(null);
    setPhase("preparing");
    let captureEnded = false;
    const endCapture = () => {
      if (!captureEnded) {
        captureEnded = true;
        onCaptureEnd?.();
      }
    };
    try {
      const { jobId } = await api.printerCreateJob({
        printerId: selected.id,
        cards: cards.map((c) => ({ id: c.id })),
        sides,
        flipMode: settings.flipMode,
        backOrder: settings.backOrder,
        encodeOptions: toEncodeOptions(settings),
        layout: toLayout(settings)
      });
      jobIdRef.current = jobId;
      for (let i = 0; i < cards.length; i++) {
        if (abandonedRef.current) return;
        const { front, back } = await captureCard(cards[i].id);
        if (sides !== "back") await api.printerAddFace({ jobId, cardId: cards[i].id, side: "front", pngBytes: front });
        if (sides !== "front") await api.printerAddFace({ jobId, cardId: cards[i].id, side: "back", pngBytes: back });
        setPrepared(i + 1);
      }
      endCapture();
      if (abandonedRef.current) return;
      setPhase("job");
      showSnapshot(await api.printerStart(jobId));
    } catch (error) {
      endCapture();
      const jobId = jobIdRef.current;
      jobIdRef.current = null;
      if (jobId) void api.printerDiscard?.(jobId);
      setLocalError(messageOf(error));
      setPhase("ready");
    }
  }

  async function act(action: (jobId: string) => Promise<PrintJobSnapshot | null> | undefined, keepStop = false) {
    const jobId = jobIdRef.current;
    if (!jobId) return;
    if (!keepStop) setStopRequested(false);
    try {
      const next = await action(jobId);
      if (next) showSnapshot(next);
    } catch (error) {
      setLocalError(messageOf(error));
    }
  }

  async function saveLog() {
    try {
      const saved = await api?.printerSaveDiagnostics?.();
      if (saved) setSavedLog(saved);
    } catch (error) {
      setLocalError(messageOf(error));
    }
  }

  const sideLabel = (side: "front" | "back" | null) =>
    side === "back" ? t("print.dialog.back") : t("print.dialog.front");

  const errorLabel = snapshot?.error ? t(`print.error.${snapshot.error.code}`) : "";
  const isRibbonQuestion = snapshot?.error?.code === "ribbonType";
  /** The printer's own status stopped the card: nothing was sent, and the user may know better. */
  const isStatusStop = snapshot?.error?.fromStatus === true;
  /** The printer reported the failure after the card was sent: the card is probably spoiled. */
  const isAfterPrint = snapshot?.error?.afterPrint === true;

  let body: React.ReactNode;
  let actions: React.ReactNode;

  /** A single card has no run to follow: the plain status says it all. */
  const tracker = (showGrid = true) =>
    cards.length > 1 || sides === "both" ? (
      <PrintBatchTracker
        cards={cards}
        sides={sides}
        flipMode={settings.flipMode}
        snapshot={snapshot}
        prepared={prepared}
        sideMs={sideMs}
        showGrid={showGrid && cards.length > 1}
      />
    ) : null;

  const closeButton = (label: string, primary = false) => (
    <button type="button" className={primary ? "primary" : undefined} onClick={onClose}>
      {label}
    </button>
  );

  if (phase === "ready") {
    const usbDown = printers !== null && !printers.usbAvailable;
    body = (
      <>
        <div className="print-row">
          <span className="print-row-label">{t("print.dialog.printer")}</span>
          <span className="print-row-value">
            {printers === null ? (
              <StatusPill tone="neutral">{t("print.dialog.searching")}</StatusPill>
            ) : selected ? (
              printers.printers.length > 1 ? (
                <select
                  className="print-select"
                  value={printerId}
                  aria-label={t("print.dialog.printer")}
                  onChange={(event) => setPrinterId(event.target.value)}
                >
                  {printers.printers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.kind === "virtual" ? t("print.virtualPrinter") : p.label}
                    </option>
                  ))}
                </select>
              ) : (
                <StatusPill tone="ok">
                  {selected.kind === "virtual"
                    ? t("print.virtualPrinter")
                    : t("print.dialog.detected", { name: selected.label })}
                </StatusPill>
              )
            ) : (
              <StatusPill tone="attention">{t("print.dialog.notDetected")}</StatusPill>
            )}
            <button type="button" className="tonal" disabled={printers === null} onClick={refreshPrinters}>
              {t("print.dialog.refresh")}
            </button>
          </span>
        </div>

        {selected && details.status !== "none" ? (
          <div className="print-details" aria-live="polite">
            {details.status === "loading" ? (
              <p className="print-hint">{t("print.info.reading")}</p>
            ) : details.status === "error" ? (
              <p className="print-hint">{t("print.info.failed", { reason: details.message })}</p>
            ) : (
              <dl className="print-details-list">
                <dt>{t("print.info.model")}</dt>
                <dd>{selected.kind === "virtual" ? t("print.virtualPrinter") : details.details.model}</dd>
                {details.details.serial ? (
                  <>
                    <dt>{t("print.info.serial")}</dt>
                    <dd>{details.details.serial}</dd>
                  </>
                ) : null}
                {details.details.version ? (
                  <>
                    <dt>{t("print.info.version")}</dt>
                    <dd>{details.details.version}</dd>
                  </>
                ) : null}
                {details.details.status.code !== "unknown" ? (
                  <>
                    <dt>{t("print.info.state")}</dt>
                    <dd>{t(`print.state.${details.details.status.code}`)}</dd>
                  </>
                ) : null}
              </dl>
            )}
            {details.status === "ready" && BLOCKING_STATES.includes(details.details.status.code) ? (
              <p className="print-warning" role="status">
                {t(`print.stateAdvice.${details.details.status.code}`)}
              </p>
            ) : null}
            {details.status === "ready" && details.details.status.ribbonLow ? (
              <p className="print-warning" role="status">
                {t("print.info.ribbonLow")}
              </p>
            ) : null}
          </div>
        ) : null}

        <div className="print-row">
          <span className="print-row-label">{t("print.dialog.badges")}</span>
          <span className="print-row-value">{t("print.dialog.badgeCount", { count: cards.length })}</span>
        </div>

        {lockedSides ? null : (
          <div className="print-row">
            <span className="print-row-label">{t("print.dialog.sides")}</span>
            <span className="print-row-value">
              <Segmented<PrintSides>
                label={t("print.dialog.sides")}
                value={sides}
                onChange={setSides}
                options={[
                  { value: "both", label: t("print.dialog.sidesBoth") },
                  { value: "front", label: t("print.dialog.front") },
                  { value: "back", label: t("print.dialog.back") }
                ]}
              />
            </span>
          </div>
        )}

        {selected ? (
          <p className="print-hint">
            {selected.kind === "virtual"
              ? t("print.dialog.virtualHint")
              : t("print.dialog.loadCards", { count: cards.length })}
          </p>
        ) : printers !== null ? (
          <p className="print-hint">
            {!usbDown
              ? t("print.dialog.plugIn")
              : printers.usbError === "unsupported"
                ? t("print.dialog.unsupported")
                : t("print.dialog.usbDown", { reason: printers.usbError ?? "" })}{" "}
            {t("print.dialog.virtualTip")}
          </p>
        ) : null}

        {localError ? (
          <p className="notice-error" role="alert">
            {localError}
          </p>
        ) : null}
      </>
    );
    actions = (
      <>
        {closeButton(t("common.cancel"))}
        <button type="button" className="primary" disabled={!selected || cards.length === 0} onClick={() => void start()}>
          {t("print.dialog.print")}
        </button>
      </>
    );
  } else if (phase === "preparing") {
    body = (
      <>
        {tracker() ?? <progress className="print-progress" max={cards.length} value={prepared} />}
        <p className="print-status">{t("print.dialog.preparing", { done: prepared, total: cards.length })}</p>
      </>
    );
    actions = null;
  } else if (state === "awaitingFlip") {
    const one = settings.flipMode === "perCard" || progress.backsLeft === 1;
    body = (
      <>
        {tracker(false)}
        <p className="print-status">{one ? t("print.dialog.flipOne") : t("print.dialog.flipStack")}</p>
        <FlipDiagram printed={t("print.flip.printedSide")} blank={t("print.flip.blankSide")} />
        <ol className="print-steps">
          <li>{one ? t("print.flip.waitOne") : t("print.flip.waitStack")}</li>
          <li>{one ? t("print.flip.turnOne") : t("print.flip.turnStack")}</li>
          <li>{one ? t("print.flip.reloadOne") : t("print.flip.reloadStack")}</li>
        </ol>
        <p className="print-warning" role="note">
          {t("print.flip.warning")}
        </p>
      </>
    );
    actions = (
      <>
        <button type="button" onClick={() => void act((id) => api?.printerCancel?.(id))}>
          {t("print.dialog.stop")}
        </button>
        <button type="button" className="primary" onClick={() => void act((id) => api?.printerContinue?.(id))}>
          {one ? t("print.dialog.printBack") : t("print.dialog.printBacks")}
        </button>
      </>
    );
  } else if (state === "error" || state === "cancelled") {
    const remaining = progress.total - progress.done;
    body = (
      <>
        {tracker()}
        {state === "error" ? (
          <>
            <p className="print-status print-status--error" role="alert">
              {errorLabel}
            </p>
            {isAfterPrint ? (
              <p className="print-hint">
                {snapshot?.error?.raw === "ribbonError" ? `${t("print.dialog.ribbonErrorHint")} ` : ""}
                {t("print.dialog.afterPrintHint")}
              </p>
            ) : isStatusStop ? (
              <p className="print-hint">
                {["feederEmpty", "coverOpen", "noRibbon", "ribbonEnded"].includes(snapshot?.error?.raw ?? "")
                  ? t("print.dialog.statusStop")
                  : t("print.dialog.statusStuck")}
              </p>
            ) : snapshot?.error?.raw && snapshot.error.code !== "needsRestart" ? (
              <p className="print-raw">
                {isRibbonQuestion
                  ? t("print.dialog.ribbonReported", { ribbon: snapshot.error.raw })
                  : t("print.dialog.printerSaid", { message: snapshot.error.raw })}
              </p>
            ) : null}
          </>
        ) : (
          <p className="print-status">{t("print.dialog.cancelled")}</p>
        )}
        <p className="print-hint">{t("print.dialog.outAndLeft", { done: progress.done, left: remaining })}</p>
        {savedLog ? <p className="print-hint">{t("print.dialog.logSaved", { path: savedLog })}</p> : null}
        {localError ? (
          <p className="notice-error" role="alert">
            {localError}
          </p>
        ) : null}
      </>
    );
    actions = (
      <>
        {closeButton(t("common.close"))}
        {state === "error" && !isRibbonQuestion && !isStatusStop ? (
          <button type="button" onClick={() => void saveLog()}>
            {t("print.dialog.saveLog")}
          </button>
        ) : null}
        {isStatusStop && remaining > 0 ? (
          <button type="button" onClick={() => void act((id) => api?.printerResume?.(id, { ignoreStatus: true }))}>
            {t("print.dialog.printAnyway")}
          </button>
        ) : null}
        {remaining > 0 ? (
          <button
            type="button"
            className="primary"
            onClick={() => void act((id) => api?.printerResume?.(id, isRibbonQuestion ? { acceptRibbon: true } : undefined))}
          >
            {isRibbonQuestion ? t("print.dialog.printAnyway") : t("print.dialog.resume")}
          </button>
        ) : null}
      </>
    );
  } else if (state === "done") {
    body = (
      <>
        {tracker()}
        <p className="print-status">{t("print.dialog.done", { count: progress.total })}</p>
        {snapshot?.virtualOutput ? <p className="print-hint">{t("print.dialog.virtualDone")}</p> : null}
      </>
    );
    actions = (
      <>
        {snapshot?.virtualOutput ? (
          <button
            type="button"
            onClick={() => {
              const jobId = jobIdRef.current;
              if (jobId) void api?.printerOpenVirtualOutput?.(jobId);
            }}
          >
            {t("print.dialog.openVirtual")}
          </button>
        ) : null}
        {closeButton(t("common.close"), true)}
      </>
    );
  } else {
    const fraction = snapshot?.stepProgress ?? 0;
    // Once every panel is sent, the printer is finishing the card on its own.
    const finishing = fraction >= 0.8;
    body = (
      <>
        {tracker() ?? (
          <progress className="print-progress" max={Math.max(1, progress.total)} value={progress.done + fraction} />
        )}
        <p className="print-status">
          {progress.rank > 0
            ? t("print.dialog.printing", {
                rank: progress.rank,
                total: cards.length,
                side: sideLabel(progress.side)
              })
            : t("print.dialog.starting")}
        </p>
        <p className="print-hint">
          {stopRequested
            ? t("print.dialog.stopping")
            : finishing
              ? t("print.dialog.finishing")
              : t("print.dialog.sending")}
        </p>
      </>
    );
    actions = (
      <button
        type="button"
        disabled={stopRequested}
        onClick={() => {
          setStopRequested(true);
          void act((id) => api?.printerCancel?.(id), true);
        }}
      >
        {t("print.dialog.stopAfterCard")}
      </button>
    );
  }

  return (
    <Dialog
      title={title ?? t("print.dialog.title")}
      onDismiss={busy || state === "awaitingFlip" ? undefined : onClose}
      actions={actions}
    >
      <div className="print-dialog">
        {body}
      </div>
    </Dialog>
  );
}

/**
 * Before and after turning the card over: the printed side was where the printer prints; the
 * blank side must now take that place. Deliberately says nothing about up or down in the
 * feeder, which depends on the printer.
 */
function FlipDiagram({ printed, blank }: { printed: string; blank: string }) {
  return (
    <svg className="print-flip" viewBox="0 0 300 96" role="img" aria-label={`${printed} → ${blank}`}>
      <g fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round">
        {/* Printed side: a card with content. */}
        <rect x="6" y="8" width="104" height="64" rx="7" fill="currentColor" fillOpacity="0.14" />
        <circle cx="34" cy="34" r="11" />
        <path d="M54 28h42M54 40h30M22 58h70" />
        {/* Turn over. */}
        <path d="M126 40h42" />
        <path d="M160 32l9 8-9 8" />
        {/* Blank side: an empty card. */}
        <rect x="190" y="8" width="104" height="64" rx="7" strokeDasharray="6 5" />
      </g>
      <g fill="currentColor" fontSize="11" fontWeight="700" textAnchor="middle">
        <text x="58" y="90">{printed}</text>
        <text x="242" y="90">{blank}</text>
      </g>
    </svg>
  );
}
