/**
 * Turns one card side (RGBA, 1016 × 648 landscape) into Evolis commands.
 * Pure: no I/O. See docs/printing/evolis-protocol.md.
 */
const { CARD, command, panelCommand, pack7, pack1 } = require("./protocol.cjs");

const DEFAULT_ENCODE_OPTIONS = Object.freeze({
  /** Which way the landscape image is turned to portrait for the print head. */
  rotation: "cw",
  /** Send pure black to the resin (K) panel so text and QR codes stay crisp. */
  resinBlack: true,
  /** A pixel is "pure black" when R, G and B are all at or below this. */
  blackThreshold: 16,
  /** -100..100 */
  brightness: 0,
  /** -100..100 */
  contrast: 0,
  /** 0.2..5; above 1 lightens mid-tones. */
  gamma: 1
});

class PrintImageError extends Error {
  constructor(message) {
    super(message);
    this.name = "PrintImageError";
  }
}

const SRC_W = CARD.WIDTH;
const SRC_H = CARD.HEIGHT;
const DST_W = CARD.DOTS_PER_LINE;
const DST_H = CARD.LINES;

/** 1016 × 648 → 648 × 1016. "cw": source top-left ends top-right. */
function rotateToPortrait(rgba, rotation) {
  const out = new Uint8Array(DST_W * DST_H * 4);
  const cw = rotation !== "ccw";
  for (let dy = 0; dy < DST_H; dy++) {
    for (let dx = 0; dx < DST_W; dx++) {
      const sx = cw ? dy : SRC_W - 1 - dy;
      const sy = cw ? SRC_H - 1 - dx : dx;
      const s = (sy * SRC_W + sx) * 4;
      const d = (dy * DST_W + dx) * 4;
      out[d] = rgba[s];
      out[d + 1] = rgba[s + 1];
      out[d + 2] = rgba[s + 2];
      out[d + 3] = rgba[s + 3];
    }
  }
  return out;
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

/** 256-entry table applying brightness, contrast then gamma to one channel. */
function buildToneTable(opts) {
  const brightness = clamp(Number(opts.brightness) || 0, -100, 100) * 2.55;
  const contrast = (100 + clamp(Number(opts.contrast) || 0, -100, 100)) / 100;
  const gamma = clamp(Number(opts.gamma) || 1, 0.2, 5);
  const table = new Uint8Array(256);
  for (let v = 0; v < 256; v++) {
    let x = v + brightness;
    x = (x - 128) * contrast + 128;
    x = clamp(x, 0, 255);
    x = 255 * Math.pow(x / 255, 1 / gamma);
    table[v] = Math.round(clamp(x, 0, 255));
  }
  return table;
}

/** Portrait RGBA → dye levels per panel. y/m/c are 0..127, k/o are 0|1. */
function separate(rgbaPortrait, opts) {
  const n = DST_W * DST_H;
  const y = new Uint8Array(n);
  const m = new Uint8Array(n);
  const c = new Uint8Array(n);
  const k = new Uint8Array(n);
  const o = new Uint8Array(n).fill(1);
  const tone = buildToneTable(opts);
  const threshold = opts.blackThreshold;
  const resin = opts.resinBlack !== false;

  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const a = rgbaPortrait[p + 3];
    let r = rgbaPortrait[p];
    let g = rgbaPortrait[p + 1];
    let b = rgbaPortrait[p + 2];
    if (a !== 255) {
      // Composite on a white card.
      r = Math.round((r * a + 255 * (255 - a)) / 255);
      g = Math.round((g * a + 255 * (255 - a)) / 255);
      b = Math.round((b * a + 255 * (255 - a)) / 255);
    }
    // Resin decision uses the untouched colour so tone settings never push text out of K.
    if (resin && r <= threshold && g <= threshold && b <= threshold) {
      k[i] = 1;
      continue;
    }
    c[i] = Math.round(((255 - tone[r]) * 127) / 255);
    m[i] = Math.round(((255 - tone[g]) * 127) / 255);
    y[i] = Math.round(((255 - tone[b]) * 127) / 255);
  }
  return { y, m, c, k, o };
}

/**
 * @param {Uint8Array} rgba 1016 × 648 landscape, 4 bytes per pixel.
 * @returns {{ setup: Buffer[], start: Buffer, panels: Array<{name: string, bytes: Buffer}>, end: Buffer }}
 */
function encodeFace(rgba, options = {}) {
  if (!rgba || rgba.length !== SRC_W * SRC_H * 4) {
    throw new PrintImageError(
      `Card image must be ${SRC_W}x${SRC_H} RGBA (${SRC_W * SRC_H * 4} bytes), got ${rgba ? rgba.length : 0}.`
    );
  }
  const opts = { ...DEFAULT_ENCODE_OPTIONS, ...options };
  const s = separate(rotateToPortrait(rgba, opts.rotation), opts);
  return {
    setup: [command("Pps;0"), command("Pwr;0"), command("Pr;ymcko"), command("Wcb;k;0")],
    start: Buffer.concat([command("Ss"), command("Sr")]),
    panels: [
      { name: "y", bytes: panelCommand("y", 128, pack7(s.y)) },
      { name: "m", bytes: panelCommand("m", 128, pack7(s.m)) },
      { name: "c", bytes: panelCommand("c", 128, pack7(s.c)) },
      { name: "k", bytes: panelCommand("k", 2, pack1(s.k)) },
      { name: "o", bytes: panelCommand("o", 2, pack1(s.o)) }
    ],
    end: command("Se")
  };
}

module.exports = {
  DEFAULT_ENCODE_OPTIONS,
  PrintImageError,
  rotateToPortrait,
  separate,
  encodeFace
};
