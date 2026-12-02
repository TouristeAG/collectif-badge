import { useSyncExternalStore } from "react";
import type { EncodeOptions, PrintBackOrder, PrintFlipMode, PrintLayout } from "../types";

/** How badges are printed. Kept in localStorage; shared by the settings page and the print dialog. */
export type PrintSettings = {
  /** Which way the landscape badge is turned for the print head. To flip if cards come out upside down. */
  rotation: "cw" | "ccw";
  /** Print pure black with the ribbon's resin panel: sharper text and QR codes. */
  resinBlack: boolean;
  /** -100..100 */
  brightness: number;
  /** -100..100 */
  contrast: number;
  /** 0.5..2; above 1 lightens mid-tones. */
  gamma: number;
  /**
   * Dots of the 648-dot print line that fall on the card. 562 on a Badgy200 (260 dpi head).
   * Lower it if the image is cut at the top and bottom, raise it if a white band remains.
   */
  activeRows: number;
  /** Vertical shift of the image, in dots; positive moves it towards the bottom of the card. */
  rowOffset: number;
  flipMode: PrintFlipMode;
  backOrder: PrintBackOrder;
  /** Offer the virtual printer, which writes each card as an image instead of printing it. */
  virtualPrinter: boolean;
};

export const DEFAULT_PRINT_SETTINGS: PrintSettings = {
  rotation: "cw",
  resinBlack: true,
  brightness: 0,
  contrast: 0,
  gamma: 1,
  activeRows: 562,
  rowOffset: 0,
  flipMode: "batch",
  backOrder: "reversed",
  virtualPrinter: false
};

export const PRINT_SETTINGS_STORAGE_KEY = "cb-print-settings";

function numberIn(value: unknown, lo: number, hi: number, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value >= lo && value <= hi ? value : fallback;
}

/** Keeps every known field that is valid; anything missing, unknown or out of range falls back to the default. */
export function normalisePrintSettings(raw: unknown): PrintSettings {
  const d = DEFAULT_PRINT_SETTINGS;
  if (!raw || typeof raw !== "object") return { ...d };
  const r = raw as Record<string, unknown>;
  return {
    rotation: r.rotation === "ccw" ? "ccw" : "cw",
    resinBlack: typeof r.resinBlack === "boolean" ? r.resinBlack : d.resinBlack,
    brightness: numberIn(r.brightness, -100, 100, d.brightness),
    contrast: numberIn(r.contrast, -100, 100, d.contrast),
    gamma: numberIn(r.gamma, 0.5, 2, d.gamma),
    activeRows: Math.round(numberIn(r.activeRows, 480, 648, d.activeRows)),
    rowOffset: Math.round(numberIn(r.rowOffset, -80, 80, d.rowOffset)),
    flipMode: r.flipMode === "perCard" ? "perCard" : "batch",
    backOrder: r.backOrder === "same" ? "same" : "reversed",
    virtualPrinter: typeof r.virtualPrinter === "boolean" ? r.virtualPrinter : d.virtualPrinter
  };
}

export function loadPrintSettings(): PrintSettings {
  try {
    const stored = localStorage.getItem(PRINT_SETTINGS_STORAGE_KEY);
    return normalisePrintSettings(stored ? JSON.parse(stored) : null);
  } catch {
    return { ...DEFAULT_PRINT_SETTINGS };
  }
}

let current: PrintSettings | null = null;
const listeners = new Set<() => void>();

function snapshot(): PrintSettings {
  if (!current) current = loadPrintSettings();
  return current;
}

export function savePrintSettings(next: PrintSettings): void {
  current = normalisePrintSettings(next);
  try {
    localStorage.setItem(PRINT_SETTINGS_STORAGE_KEY, JSON.stringify(current));
  } catch {
    /* the settings still apply for this session */
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function usePrintSettings(): [PrintSettings, (patch: Partial<PrintSettings>) => void] {
  const settings = useSyncExternalStore(subscribe, snapshot);
  return [settings, (patch) => savePrintSettings({ ...snapshot(), ...patch })];
}

export function toEncodeOptions(settings: PrintSettings): EncodeOptions {
  return {
    rotation: settings.rotation,
    resinBlack: settings.resinBlack,
    brightness: settings.brightness,
    contrast: settings.contrast,
    gamma: settings.gamma
  };
}

export function toLayout(settings: PrintSettings): PrintLayout {
  return { activeRows: settings.activeRows, rowOffset: settings.rowOffset };
}
