import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import {
  LOGO_BOX_PCT,
  NUMBER_FONT_SIZE_PCT,
  numberFont,
  type CardElementPlacement,
  type CloakroomSettings,
  type FaceLayout
} from "../lib/cloakroom";

export type CloakroomElement = "number" | "logo";

type Props = {
  number: number | null;
  background: string;
  numberStyle: CloakroomSettings["numberStyle"];
  /** What this face shows; null for a back in the background colour only. */
  layout: FaceLayout | null;
  logoSrc: string | null;
  variant: "preview" | "export";
  /** Preview only: makes the number and the logo draggable. */
  onMove?: (element: CloakroomElement, placement: CardElementPlacement) => void;
  /** Preview only: drawn where the logo goes while none is loaded. */
  logoPlaceholder?: string;
  labels?: { number: string; logo: string };
};

/** Distance, in % of the card, under which an element snaps to the card's centre line. */
const SNAP = 1.2;

/**
 * One side of a cloakroom card. The card is a size container: positions are in % and the number
 * is sized in `cqh`, so the preview and the 1712 × 1080 export are the same drawing.
 */
export function CloakroomCard({
  number,
  background,
  numberStyle,
  layout,
  logoSrc,
  variant,
  onMove,
  logoPlaceholder,
  labels
}: Props) {
  const cardRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{
    element: CloakroomElement;
    pointerId: number;
    startX: number;
    startY: number;
    from: CardElementPlacement;
  } | null>(null);
  const [guides, setGuides] = useState<{ v: boolean; h: boolean }>({ v: false, h: false });
  const [dragging, setDragging] = useState<CloakroomElement | null>(null);

  const editable = variant === "preview" && Boolean(onMove);
  const font = numberFont(numberStyle.font);
  const placementOf = (element: CloakroomElement) =>
    element === "number" ? layout!.numberPlacement : layout!.logoPlacement;

  const onPointerDown = (element: CloakroomElement) => (event: PointerEvent<HTMLElement>) => {
    if (!editable || !layout || event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      element,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      from: placementOf(element)
    };
    setDragging(element);
  };

  const onPointerMove = (event: PointerEvent<HTMLElement>) => {
    const current = drag.current;
    const rect = cardRef.current?.getBoundingClientRect();
    if (!current || current.pointerId !== event.pointerId || !rect || !onMove) return;
    let x = current.from.x + ((event.clientX - current.startX) / rect.width) * 100;
    let y = current.from.y + ((event.clientY - current.startY) / rect.height) * 100;
    const v = Math.abs(x - 50) < SNAP && !event.altKey;
    const h = Math.abs(y - 50) < SNAP && !event.altKey;
    if (v) x = 50;
    if (h) y = 50;
    x = Math.min(110, Math.max(-10, x));
    y = Math.min(110, Math.max(-10, y));
    setGuides({ v, h });
    onMove(current.element, { ...current.from, x: round(x), y: round(y) });
  };

  const endDrag = (event: PointerEvent<HTMLElement>) => {
    if (drag.current?.pointerId !== event.pointerId) return;
    drag.current = null;
    setDragging(null);
    setGuides({ v: false, h: false });
  };

  const onKeyDown = (element: CloakroomElement) => (event: KeyboardEvent<HTMLElement>) => {
    if (!onMove || !layout) return;
    const step = event.shiftKey ? 2 : 0.5;
    const from = placementOf(element);
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step]
    };
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    onMove(element, { ...from, x: round(from.x + move[0]), y: round(from.y + move[1]) });
  };

  const handlers = (element: CloakroomElement) =>
    editable
      ? {
          onPointerDown: onPointerDown(element),
          onPointerMove,
          onPointerUp: endDrag,
          onPointerCancel: endDrag,
          onKeyDown: onKeyDown(element),
          tabIndex: 0,
          role: "button",
          "aria-label": labels?.[element],
          "data-dragging": dragging === element ? "" : undefined
        }
      : {};

  const np = layout?.numberPlacement;
  const lp = layout?.logoPlacement;
  const showLogo = Boolean(layout?.showLogo && (logoSrc || (editable && logoPlaceholder)));
  const showNumber = Boolean(layout?.showNumber && number !== null);

  return (
    <div
      ref={cardRef}
      className={`cloak-card cloak-card--${variant}`}
      style={{ backgroundColor: background }}
      data-editable={editable ? "" : undefined}
    >
      {showLogo && lp ? (
        <div
          className={`cloak-card-logo${logoSrc ? "" : " cloak-card-logo--placeholder"}`}
          style={{
            left: `${lp.x}%`,
            top: `${lp.y}%`,
            width: `${LOGO_BOX_PCT.width * lp.scale}%`,
            height: `${LOGO_BOX_PCT.height * lp.scale}%`
          }}
          {...handlers("logo")}
        >
          {logoSrc ? <img src={logoSrc} alt="" draggable={false} /> : <span>{logoPlaceholder}</span>}
        </div>
      ) : null}

      {showNumber && np ? (
        <div
          className="cloak-card-number"
          style={{
            left: `${np.x}%`,
            top: `${np.y}%`,
            fontSize: `${NUMBER_FONT_SIZE_PCT * np.scale}cqh`,
            fontFamily: font.css,
            fontWeight: numberStyle.bold && !font.singleWeight ? 700 : 400,
            color: numberStyle.color
          }}
          {...handlers("number")}
        >
          {number}
        </div>
      ) : null}

      {guides.v ? <span className="cloak-guide cloak-guide--v" aria-hidden="true" /> : null}
      {guides.h ? <span className="cloak-guide cloak-guide--h" aria-hidden="true" /> : null}
    </div>
  );
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}
