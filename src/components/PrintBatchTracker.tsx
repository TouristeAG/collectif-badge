import { useLayoutEffect, useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import type { PrintFlipMode, PrintJobSnapshot, PrintSides, PrintStepStatus } from "../types";
import { CheckIcon } from "./Icons";

type Props = {
  /** Cards in print order; only their rank is ever shown. */
  cards: Array<{ id: string }>;
  sides: PrintSides;
  flipMode: PrintFlipMode;
  /** Null while the cards are still being prepared. */
  snapshot: PrintJobSnapshot | null;
  /** Cards captured so far, while preparing. */
  prepared: number;
  /** Average time of one printed side, from `useSideTimer`; null until one side is out. */
  sideMs: number | null;
  /** The grid of cards; left out where the dialog needs the room (turning the stack over). */
  showGrid?: boolean;
};

type StageKey = "prepare" | "fronts" | "flip" | "backs" | "print" | "done";

type CardView = {
  id: string;
  rank: number;
  /** Sides printed. */
  done: number;
  /** Sides to print. */
  required: number;
  /** 0..1, counting the side being printed. */
  fill: number;
  current: boolean;
  failed: boolean;
  /** Captured and handed to the printer, while preparing. */
  ready: boolean;
};

/** Above this many cards the tiles drop their number and become dots. */
const COMPACT_FROM = 60;

/**
 * Where a run of badges stands: the stages of the job, how many badges are out, the time left
 * and one tile per card that fills as its sides are printed.
 */
export function PrintBatchTracker({ cards, sides, flipMode, snapshot, prepared, sideMs, showGrid = true }: Props) {
  const { t, i18n } = useTranslation();
  const steps = snapshot?.steps ?? null;
  const state = snapshot?.state ?? null;
  const fraction = state === "printing" ? (snapshot?.stepProgress ?? 0) : 0;
  const twoSided = sides === "both";

  const stages: StageKey[] = useMemo(() => {
    if (twoSided && flipMode === "batch") return ["prepare", "fronts", "flip", "backs", "done"];
    return ["prepare", "print", "done"];
  }, [twoSided, flipMode]);

  const stageIndex = useMemo(() => {
    if (!snapshot) return 0;
    if (state === "done") return stages.length - 1;
    if (state === "awaitingFlip" && stages.includes("flip")) return stages.indexOf("flip");
    const step = snapshot.steps[snapshot.current];
    if (stages.includes("fronts")) {
      return stages.indexOf(step?.type === "print" && step.side === "back" ? "backs" : "fronts");
    }
    return stages.indexOf("print");
  }, [snapshot, state, stages]);
  const stageStopped = state === "error" || state === "cancelled";

  const views: CardView[] = useMemo(() => {
    const required = sides === "both" ? 2 : 1;
    const bySide = new Map<string, PrintStepStatus[]>();
    for (const step of steps ?? []) {
      if (step.type !== "print") continue;
      const list = bySide.get(step.cardId) ?? [];
      list.push(step.status);
      bySide.set(step.cardId, list);
    }
    return cards.map((card, index) => {
      const statuses = bySide.get(card.id) ?? [];
      const done = statuses.filter((s) => s === "done").length;
      const current = statuses.includes("printing");
      return {
        id: card.id,
        rank: index + 1,
        done,
        required,
        fill: Math.min(1, (done + (current ? fraction : 0)) / required),
        current,
        failed: statuses.includes("failed"),
        ready: index < prepared
      };
    });
  }, [cards, steps, sides, fraction, prepared]);

  const totalSides = steps ? steps.filter((s) => s.type === "print").length : 0;
  const doneSides = steps ? steps.filter((s) => s.type === "print" && s.status === "done").length : 0;
  const cardsDone = views.filter((v) => v.done >= v.required).length;
  const ratio = steps
    ? totalSides > 0
      ? Math.min(1, (doneSides + fraction) / totalSides)
      : 0
    : cards.length > 0
      ? prepared / cards.length
      : 0;
  const percent = Math.floor(ratio * 100);
  const percentText = new Intl.NumberFormat(i18n.language, { style: "percent" }).format(percent / 100);
  const sidesLeft = totalSides - doneSides - fraction;
  /** Seconds of printing left. */
  const eta = sideMs !== null && sidesLeft > 0 ? (sideMs * sidesLeft) / 1000 : null;

  const counter = steps ? cardsDone : prepared;
  const counterLabel = steps
    ? t("print.tracker.badgesPrinted", { count: counter })
    : t("print.tracker.badgesReady", { count: counter });
  const finished = state === "done";

  return (
    <div className={`print-tracker${finished ? " is-finished" : ""}${stageStopped ? " is-stopped" : ""}`}>
      <ol className="print-stages" aria-label={t("print.tracker.stages")}>
        {stages.map((key, index) => {
          const status =
            index < stageIndex || (finished && index === stageIndex)
              ? "done"
              : index === stageIndex
                ? stageStopped
                  ? "stopped"
                  : "current"
                : "todo";
          return (
            <li key={key} className={`print-stage is-${status}`} aria-current={status === "current" ? "step" : undefined}>
              <span className="print-stage-dot" aria-hidden="true">
                {status === "done" ? <CheckIcon size={12} /> : status === "stopped" ? "!" : null}
              </span>
              <span className="print-stage-label">{t(`print.tracker.stage.${key}`)}</span>
            </li>
          );
        })}
      </ol>

      <div className="print-counter">
        <div className="print-counter-main">
          <span className="print-counter-value">
            {counter}
            <span className="print-counter-total">/{cards.length}</span>
          </span>
          <span className="print-counter-label">{counterLabel}</span>
        </div>
        <div className="print-counter-side">
          <span className="print-counter-percent">{percentText}</span>
          {eta !== null && state === "printing" ? (
            <span className="print-counter-eta">
              {eta < 60 ? t("print.tracker.etaSoon") : t("print.tracker.etaMinutes", { count: Math.ceil(eta / 60) })}
            </span>
          ) : null}
        </div>
      </div>

      <div
        className={`print-bar${state === "printing" ? " is-moving" : ""}`}
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-label={counterLabel}
      >
        <span className="print-bar-fill" style={{ width: `${ratio * 100}%` }} />
      </div>

      {showGrid ? <CardGrid views={views} preparing={!steps} twoSided={twoSided} /> : null}
    </div>
  );
}

function CardGrid({ views, preparing, twoSided }: { views: CardView[]; preparing: boolean; twoSided: boolean }) {
  const { t } = useTranslation();
  const gridRef = useRef<HTMLDivElement>(null);
  const compact = views.length > COMPACT_FROM;
  const focusIndex = preparing ? views.findIndex((v) => !v.ready) : views.findIndex((v) => v.current || v.failed);

  // Keep the card being worked on in sight in a long run, without moving the dialog itself.
  useLayoutEffect(() => {
    const grid = gridRef.current;
    if (!grid || focusIndex < 0) return;
    const tile = grid.children[focusIndex] as HTMLElement | undefined;
    if (!tile) return;
    const top = tile.offsetTop - grid.offsetTop;
    const bottom = top + tile.offsetHeight;
    if (top < grid.scrollTop) grid.scrollTop = top - 6;
    else if (bottom > grid.scrollTop + grid.clientHeight) grid.scrollTop = bottom - grid.clientHeight + 6;
  }, [focusIndex]);

  const tileTitle = (v: CardView) => {
    const what = v.failed
      ? t("print.tracker.tile.failed")
      : v.current
        ? t("print.tracker.tile.printing")
        : v.done >= v.required
          ? t("print.tracker.tile.done")
          : v.done > 0
            ? t("print.tracker.tile.frontDone")
            : preparing
              ? v.ready
                ? t("print.tracker.tile.ready")
                : t("print.tracker.tile.preparing")
              : t("print.tracker.tile.todo");
    return t("print.tracker.tile.label", { rank: v.rank, state: what });
  };

  return (
    <>
      <div ref={gridRef} className={`print-cards${compact ? " is-compact" : ""}`} aria-hidden="true">
        {views.map((v) => {
          const cls = [
            "print-card",
            v.done >= v.required ? "is-done" : v.done > 0 ? "is-half" : "",
            v.current ? "is-current" : "",
            v.failed ? "is-failed" : "",
            preparing ? (v.ready ? "is-ready" : "is-waiting") : ""
          ]
            .filter(Boolean)
            .join(" ");
          return (
            <span key={v.id} className={cls} title={tileTitle(v)} style={{ "--fill": v.fill } as React.CSSProperties}>
              {compact ? null : <span className="print-card-rank">{v.rank}</span>}
            </span>
          );
        })}
      </div>
      {preparing ? null : (
        <ul className="print-legend" aria-hidden="true">
          <li>
            <span className="print-legend-swatch is-done" />
            {t("print.tracker.legend.done")}
          </li>
          {twoSided ? (
            <li>
              <span className="print-legend-swatch is-half" />
              {t("print.tracker.legend.half")}
            </li>
          ) : null}
          <li>
            <span className="print-legend-swatch" />
            {t("print.tracker.legend.todo")}
          </li>
        </ul>
      )}
    </>
  );
}
