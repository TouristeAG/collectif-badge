/** Print raster of a card: 1016 × 648 px at 300 dpi. */
const W = 1016;
const H = 648;
const PX_PER_MM = 300 / 25.4;

/**
 * Draws the calibration card used for a first print: edge frames to check alignment,
 * colour bands and a grey ramp to check colours, small text to check sharpness, and an
 * arrow to check which way up the card comes out.
 */
export async function renderTestCardPng(): Promise<Uint8Array> {
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable.");

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);

  // Frames: one pixel on the very edge, one 3 mm inside.
  ctx.strokeStyle = "#000000";
  ctx.lineWidth = 1;
  ctx.strokeRect(0.5, 0.5, W - 1, H - 1);
  const inset = Math.round(3 * PX_PER_MM);
  ctx.strokeRect(inset + 0.5, inset + 0.5, W - 2 * inset - 1, H - 2 * inset - 1);

  const left = inset + 30;
  const right = W - inset - 30;
  const width = right - left;

  ctx.fillStyle = "#000000";
  ctx.textBaseline = "top";
  ctx.font = "bold 34px sans-serif";
  ctx.fillText("Collectif Badgé — carte de test", left, inset + 24);

  // Colour bands.
  const bands = ["#00ffff", "#ff00ff", "#ffff00", "#ff0000", "#00ff00", "#0000ff", "#000000"];
  const bandTop = inset + 84;
  const bandH = 110;
  const bandW = width / bands.length;
  bands.forEach((colour, i) => {
    ctx.fillStyle = colour;
    ctx.fillRect(Math.round(left + i * bandW), bandTop, Math.ceil(bandW), bandH);
  });

  // Grey ramp, 16 steps from white to black.
  const rampTop = bandTop + bandH + 18;
  const rampH = 70;
  const stepW = width / 16;
  for (let i = 0; i < 16; i++) {
    const v = Math.round(255 - (i * 255) / 15);
    ctx.fillStyle = `rgb(${v}, ${v}, ${v})`;
    ctx.fillRect(Math.round(left + i * stepW), rampTop, Math.ceil(stepW), rampH);
  }
  ctx.strokeStyle = "#000000";
  ctx.strokeRect(left + 0.5, rampTop + 0.5, width - 1, rampH - 1);

  // Sharpness: 6 pt and 10 pt black text (1 pt = 300/72 px).
  const textTop = rampTop + rampH + 22;
  ctx.fillStyle = "#000000";
  ctx.font = `${Math.round((6 * 300) / 72)}px sans-serif`;
  ctx.fillText("6 pt — ABCDEFGHIJKLM abcdefghijklm 0123456789", left, textTop);
  ctx.font = `${Math.round((10 * 300) / 72)}px sans-serif`;
  ctx.fillText("10 pt — Texte noir net 0123456789", left, textTop + 36);

  // Hairlines: 1, 2 and 3 px.
  const lineTop = textTop + 96;
  [1, 2, 3].forEach((thickness, i) => {
    ctx.fillRect(left, lineTop + i * 12, 260, thickness);
  });

  // Which way is up, and which edge is the left one.
  ctx.font = "bold 30px sans-serif";
  ctx.textAlign = "right";
  ctx.fillText("↑ HAUT", right, lineTop - 8);
  ctx.textAlign = "left";
  ctx.font = "22px sans-serif";
  ctx.fillText("← bord gauche", left + 290, lineTop);

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("Could not render the test card.");
  return new Uint8Array(await blob.arrayBuffer());
}
