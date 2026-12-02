/*
 * Cloakroom cards: numbered cards handed out against a coat. Everything here is kept on this
 * computer (localStorage): the design, the colour presets and the venue logo.
 */

/** Position of an element: its centre, in % of the card's width (x) and height (y). */
export type CardElementPlacement = {
  x: number;
  y: number;
  /** Size multiplier; 1 is the size of the original Badgy Studio model. */
  scale: number;
};

export type ColorPreset = {
  id: string;
  name: string;
  /** #rrggbb */
  color: string;
  /** Optional numbers this colour belongs to, same syntax as the number list ("1-100"). */
  range: string;
};

/** Back of the card: none, the front's design, its own design, or the background colour only. */
export type CloakroomBack = "none" | "same" | "custom" | "solid";

/** What one face shows and where. */
export type FaceLayout = {
  showNumber: boolean;
  showLogo: boolean;
  numberPlacement: CardElementPlacement;
  logoPlacement: CardElementPlacement;
};

export type NumberFontId =
  | "arial"
  | "archivo-black"
  | "archivo-narrow"
  | "nunito"
  | "impact"
  | "verdana"
  | "trebuchet"
  | "georgia"
  | "times"
  | "courier";

export type CloakroomSettings = {
  /** Numbers to make, as typed: "1, 2-5, 7". */
  numbers: string;
  /** Background colour used when no preset range applies. */
  color: string;
  /** Numbers listed in a preset take that preset's colour automatically. */
  autoColor: boolean;
  presets: ColorPreset[];
  numberStyle: { font: NumberFontId; bold: boolean; color: string };
  front: FaceLayout;
  /** Used when `back` is "custom". */
  backLayout: FaceLayout;
  back: CloakroomBack;
};

export type NumberFont = {
  id: NumberFontId;
  label: string;
  css: string;
  /** Only has one (heavy) weight: the bold option does nothing. */
  singleWeight?: boolean;
};

/** Typefaces offered for the number. Arial is the original model's. */
export const NUMBER_FONTS: NumberFont[] = [
  { id: "arial", label: "Arial", css: 'Arial, "Helvetica Neue", Helvetica, sans-serif' },
  { id: "archivo-black", label: "Archivo Black", css: '"Archivo Black", Arial, sans-serif', singleWeight: true },
  { id: "archivo-narrow", label: "Archivo Narrow", css: '"Archivo Narrow", "Arial Narrow", sans-serif' },
  { id: "nunito", label: "Nunito", css: 'Nunito, Arial, sans-serif' },
  { id: "impact", label: "Impact", css: 'Impact, Haettenschweiler, "Arial Narrow Bold", sans-serif', singleWeight: true },
  { id: "verdana", label: "Verdana", css: "Verdana, Geneva, sans-serif" },
  { id: "trebuchet", label: "Trebuchet MS", css: '"Trebuchet MS", "Lucida Grande", sans-serif' },
  { id: "georgia", label: "Georgia", css: "Georgia, serif" },
  { id: "times", label: "Times New Roman", css: '"Times New Roman", Times, serif' },
  { id: "courier", label: "Courier New", css: '"Courier New", Courier, monospace' }
];

export function numberFont(id: NumberFontId): NumberFont {
  return NUMBER_FONTS.find((f) => f.id === id) ?? NUMBER_FONTS[0];
}

/*
 * Geometry of the original model ("modele badge vestiaire.bs", card 8573 × 5398 hundredths of mm):
 * number box 1795→6778 × 1891→3507, Arial at automatic size; logo box -305→3523 × -300→3013,
 * image kept in proportion inside it. That image carried a 16 % transparent margin on each side,
 * so the visible logo was a 22.6 mm square centred at (16.1 mm, 13.6 mm). Uploaded logos are
 * usually cropped tight, so the box below is that visible square.
 */
/** Number height: font size in % of the card height at scale 1. */
export const NUMBER_FONT_SIZE_PCT = 26.3;
/** Logo box size in % of the card, at scale 1. */
export const LOGO_BOX_PCT = { width: 26.32, height: 41.8 };

export const DEFAULT_NUMBER_PLACEMENT: CardElementPlacement = { x: 50, y: 50, scale: 1 };
export const DEFAULT_LOGO_PLACEMENT: CardElementPlacement = { x: 18.77, y: 25.13, scale: 1 };

export const DEFAULT_FRONT_LAYOUT: FaceLayout = {
  showNumber: true,
  showLogo: true,
  numberPlacement: DEFAULT_NUMBER_PLACEMENT,
  logoPlacement: DEFAULT_LOGO_PLACEMENT
};

/** A back of its own starts as the logo alone, large and centred. */
export const DEFAULT_BACK_LAYOUT: FaceLayout = {
  showNumber: false,
  showLogo: true,
  numberPlacement: DEFAULT_NUMBER_PLACEMENT,
  logoPlacement: { x: 50, y: 50, scale: 2 }
};

/** Layout drawn on the back, or null when the back is the background colour only (or absent). */
export function backLayoutOf(settings: CloakroomSettings): FaceLayout | null {
  if (settings.back === "same") return settings.front;
  if (settings.back === "custom") return settings.backLayout;
  return null;
}

export const DEFAULT_CLOAKROOM_SETTINGS: CloakroomSettings = {
  numbers: "1",
  color: "#00ffff",
  autoColor: true,
  presets: [{ id: "cyan", name: "Cyan", color: "#00ffff", range: "" }],
  numberStyle: { font: "arial", bold: false, color: "#000000" },
  front: DEFAULT_FRONT_LAYOUT,
  backLayout: DEFAULT_BACK_LAYOUT,
  back: "none"
};

/** Most cards made in one go; a batch is rendered card by card. */
export const MAX_CARDS = 1000;
const MAX_NUMBER = 99999;

export type ParsedNumbers = {
  /** Distinct numbers, ascending. */
  numbers: number[];
  /** Parts that could not be read, as typed. */
  invalid: string[];
  /** True when the list was cut at MAX_CARDS. */
  truncated: boolean;
};

/**
 * Reads "1, 2-5, 7" (commas, semicolons, spaces or new lines between parts; "-", "–" or "à"/"to"
 * inside a range) into 1, 2, 3, 4, 5, 7. A reversed range counts the same as the right way round.
 */
export function parseNumberList(input: string): ParsedNumbers {
  const parts = input
    .replace(/\s*(?:-|–|—|à|to)\s*/gi, "-")
    .split(/[\s,;]+/)
    .map((part) => part.trim())
    .filter(Boolean);
  const seen = new Set<number>();
  const invalid: string[] = [];
  let truncated = false;
  for (const part of parts) {
    const match = /^(\d+)(?:-(\d+))?$/.exec(part);
    if (!match) {
      invalid.push(part);
      continue;
    }
    let from = Number(match[1]);
    let to = match[2] === undefined ? from : Number(match[2]);
    if (from > to) [from, to] = [to, from];
    if (to > MAX_NUMBER) {
      invalid.push(part);
      continue;
    }
    for (let n = from; n <= to; n++) {
      if (seen.size >= MAX_CARDS && !seen.has(n)) {
        truncated = true;
        break;
      }
      seen.add(n);
    }
  }
  return { numbers: [...seen].sort((a, b) => a - b), invalid, truncated };
}

export type CardColor = { color: string; /** Null: the chosen colour. */ preset: ColorPreset | null };

/**
 * Returns the background of each number: with automatic colour on, the preset whose numbers hold
 * it; otherwise, or for numbers in no preset, the chosen colour. When several presets hold a
 * number, the most precise one (fewest numbers) wins, so "0-999 cyan" can serve as a catch-all
 * under "100-199 orange"; between presets of the same size, the first in the list wins.
 */
export function colorResolver(settings: CloakroomSettings): (n: number) => CardColor {
  const fallback: CardColor = {
    color: isHexColor(settings.color) ? settings.color : DEFAULT_CLOAKROOM_SETTINGS.color,
    preset: null
  };
  const byNumber = new Map<number, CardColor>();
  if (settings.autoColor) {
    const ranged = settings.presets
      .filter((preset) => preset.range.trim() && isHexColor(preset.color))
      .map((preset) => ({ preset, numbers: parseNumberList(preset.range).numbers }))
      // Array.prototype.sort is stable: equal sizes keep the list order.
      .sort((a, b) => a.numbers.length - b.numbers.length);
    for (const { preset, numbers } of ranged) {
      for (const n of numbers) {
        if (!byNumber.has(n)) byNumber.set(n, { color: preset.color, preset });
      }
    }
  }
  return (n) => byNumber.get(n) ?? fallback;
}

export function colorForNumber(n: number, settings: CloakroomSettings): string {
  return colorResolver(settings)(n).color;
}

/** Numbers grouped by the colour they will get, in order of first appearance. */
export function groupByColor(
  numbers: number[],
  settings: CloakroomSettings
): Array<CardColor & { numbers: number[] }> {
  const resolve = colorResolver(settings);
  const groups = new Map<string, CardColor & { numbers: number[] }>();
  for (const n of numbers) {
    const card = resolve(n);
    const key = card.preset ? `p:${card.preset.id}` : "chosen";
    const group = groups.get(key);
    if (group) group.numbers.push(n);
    else groups.set(key, { ...card, numbers: [n] });
  }
  return [...groups.values()];
}

export function isHexColor(value: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(value.trim());
}

/** Black or white, whichever reads better on `hex`. */
export function readableInk(hex: string): string {
  if (!isHexColor(hex)) return "#000000";
  const v = parseInt(hex.slice(1), 16);
  const r = (v >> 16) & 255;
  const g = (v >> 8) & 255;
  const b = v & 255;
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? "#000000" : "#ffffff";
}

export function newPresetId(): string {
  return Math.random().toString(36).slice(2, 10);
}

// ── Storage ──────────────────────────────────────────────────────────────────

const SETTINGS_KEY = "cb-cloakroom";
const LOGO_KEY = "cb-cloakroom-logo";

function clampPlacement(value: unknown, fallback: CardElementPlacement): CardElementPlacement {
  const v = (value ?? {}) as Partial<CardElementPlacement>;
  const num = (x: unknown, min: number, max: number, d: number) =>
    typeof x === "number" && Number.isFinite(x) ? Math.min(max, Math.max(min, x)) : d;
  return {
    x: num(v.x, -50, 150, fallback.x),
    y: num(v.y, -50, 150, fallback.y),
    scale: num(v.scale, 0.2, 5, fallback.scale)
  };
}

function readLayout(value: unknown, fallback: FaceLayout): FaceLayout {
  const v = (value ?? {}) as Partial<FaceLayout>;
  return {
    showNumber: typeof v.showNumber === "boolean" ? v.showNumber : fallback.showNumber,
    showLogo: typeof v.showLogo === "boolean" ? v.showLogo : fallback.showLogo,
    numberPlacement: clampPlacement(v.numberPlacement, fallback.numberPlacement),
    logoPlacement: clampPlacement(v.logoPlacement, fallback.logoPlacement)
  };
}

export function loadCloakroomSettings(): CloakroomSettings {
  const d = DEFAULT_CLOAKROOM_SETTINGS;
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return d;
    const s = JSON.parse(raw) as Partial<CloakroomSettings> & {
      /** Before faces had their own layout, the front's placements lived at the top level. */
      numberPlacement?: unknown;
      logoPlacement?: unknown;
    };
    const style = (s.numberStyle ?? {}) as Partial<CloakroomSettings["numberStyle"]>;
    return {
      numbers: typeof s.numbers === "string" ? s.numbers : d.numbers,
      color: typeof s.color === "string" ? s.color : d.color,
      autoColor: typeof s.autoColor === "boolean" ? s.autoColor : true,
      presets: Array.isArray(s.presets)
        ? s.presets
            .filter((p): p is ColorPreset => Boolean(p) && typeof p.color === "string")
            .map((p) => ({
              id: typeof p.id === "string" ? p.id : newPresetId(),
              name: typeof p.name === "string" ? p.name : "",
              color: p.color,
              range: typeof p.range === "string" ? p.range : ""
            }))
        : d.presets,
      numberStyle: {
        font: NUMBER_FONTS.some((f) => f.id === style.font) ? (style.font as NumberFontId) : d.numberStyle.font,
        bold: typeof style.bold === "boolean" ? style.bold : d.numberStyle.bold,
        color: typeof style.color === "string" ? style.color : d.numberStyle.color
      },
      front: readLayout(s.front ?? { numberPlacement: s.numberPlacement, logoPlacement: s.logoPlacement }, d.front),
      backLayout: readLayout(s.backLayout, d.backLayout),
      back: s.back === "same" || s.back === "custom" || s.back === "solid" ? s.back : "none"
    };
  } catch {
    return d;
  }
}

export function saveCloakroomSettings(settings: CloakroomSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    /* the settings still apply for this session */
  }
}

export function loadCloakroomLogo(): string | null {
  try {
    return localStorage.getItem(LOGO_KEY);
  } catch {
    return null;
  }
}

/** False when the logo could not be kept (storage full or unavailable). */
export function saveCloakroomLogo(dataUrl: string | null): boolean {
  try {
    if (dataUrl) localStorage.setItem(LOGO_KEY, dataUrl);
    else localStorage.removeItem(LOGO_KEY);
    return true;
  } catch {
    return false;
  }
}

/** Above this many characters, a logo is redrawn smaller before it is stored. */
const LOGO_MAX_CHARS = 2_500_000;
const LOGO_MAX_EDGE = 1600;

function readAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error("read failed"));
    reader.readAsDataURL(file);
  });
}

/**
 * Reads an uploaded logo. PNG, SVG, WebP and GIF keep their transparency; a large file is redrawn
 * as a PNG of at most 1600 px, which keeps transparency too.
 */
export async function readLogoFile(file: File): Promise<string> {
  const dataUrl = await readAsDataUrl(file);
  if (dataUrl.length <= LOGO_MAX_CHARS || file.type === "image/svg+xml") return dataUrl;
  const img = new Image();
  img.src = dataUrl;
  await img.decode();
  const ratio = Math.min(1, LOGO_MAX_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(img.naturalWidth * ratio));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * ratio));
  const ctx = canvas.getContext("2d");
  if (!ctx) return dataUrl;
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/png");
}
