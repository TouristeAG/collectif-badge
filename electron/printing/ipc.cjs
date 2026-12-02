/**
 * Bridges the renderer and the printing code: stores the card sides it is sent,
 * runs one job at a time and pushes its state back to the window.
 */
const path = require("node:path");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const { CARD } = require("./protocol.cjs");
const { PrintImageError } = require("./encoder.cjs");
const { PrintJob, planSteps } = require("./job.cjs");
const { createSessionLog, listSessionLogs } = require("./diagnostics.cjs");
const {
  listPrinters,
  openTransport,
  describeUsb,
  printerDetails,
  VIRTUAL_PRINTER_ID
} = require("./transport/index.cjs");

/** Pause between virtual cards so the progress screens can be seen. */
const VIRTUAL_CARD_DELAY_MS = 700;

function bgraToRgba(bgra) {
  const out = new Uint8Array(bgra.length);
  for (let i = 0; i < bgra.length; i += 4) {
    out[i] = bgra[i + 2];
    out[i + 1] = bgra[i + 1];
    out[i + 2] = bgra[i];
    out[i + 3] = bgra[i + 3];
  }
  return out;
}

/**
 * True when the image is card-shaped. The print raster (1016 × 648) is about 1 % taller than
 * a CR80 card (85.6 × 54 mm) because it bleeds past the edges, so both shapes are accepted.
 */
function aspectOk(width, height) {
  if (!(width > 0) || !(height > 0)) return false;
  const expected = CARD.WIDTH / CARD.HEIGHT;
  return Math.abs(width / height - expected) / expected <= 0.03;
}

/**
 * Scale-to-cover geometry: the image is scaled uniformly until it covers the raster, then the
 * overflow is cropped equally on both sides. Never stretches.
 * @returns {{ scaledWidth: number, scaledHeight: number, cropX: number, cropY: number }}
 */
function coverGeometry(width, height) {
  const scale = Math.max(CARD.WIDTH / width, CARD.HEIGHT / height);
  const scaledWidth = Math.max(CARD.WIDTH, Math.round(width * scale));
  const scaledHeight = Math.max(CARD.HEIGHT, Math.round(height * scale));
  return {
    scaledWidth,
    scaledHeight,
    cropX: Math.floor((scaledWidth - CARD.WIDTH) / 2),
    cropY: Math.floor((scaledHeight - CARD.HEIGHT) / 2)
  };
}

/**
 * Print-head geometry. The line sent to the printer is always 648 dots, but the Badgy200's
 * head is 260 dpi across the card (the feed direction is 300 dpi), so 648 dots cover 63 mm:
 * more than the card's 54 mm. The image must therefore be squeezed into the rows that land
 * on the card (562 dots = 54.9 mm at 260 dpi) and centred, or it prints stretched and cut.
 * Measured on a real Badgy200; both values are adjustable in Settings › Printer.
 */
const DEFAULT_LAYOUT = Object.freeze({ activeRows: 562, rowOffset: 0 });

/** @returns {{ rows: number, top: number }} how many raster rows the image fills, and from which row */
function rowLayout(layout) {
  const rows = Math.min(CARD.HEIGHT, Math.max(1, Math.round(layout.activeRows)));
  const centred = Math.floor((CARD.HEIGHT - rows) / 2);
  const top = Math.min(CARD.HEIGHT - rows, Math.max(0, centred + Math.round(layout.rowOffset)));
  return { rows, top };
}

/** Pastes a 1016 × `rows` image (4 bytes per pixel) into a white 1016 × 648 raster at row `top`. */
function placeRows(src, rows, top) {
  const stride = CARD.WIDTH * 4;
  const out = Buffer.alloc(stride * CARD.HEIGHT, 255);
  Buffer.from(src.buffer, src.byteOffset, stride * rows).copy(out, top * stride);
  return out;
}

/** Takes rows `top`..`top + rows` back out of a full raster. */
function cropRows(raster, rows, top) {
  const stride = CARD.WIDTH * 4;
  return Buffer.from(raster.subarray(top * stride, (top + rows) * stride));
}

const oneOf = (value, allowed, fallback) => (allowed.includes(value) ? value : fallback);
function numberIn(value, lo, hi, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(hi, Math.max(lo, n));
}

function sanitizeJobPayload(payload) {
  const p = payload || {};
  if (typeof p.printerId !== "string" || !p.printerId) throw new Error("No printer selected.");
  const cardIds = [];
  for (const c of Array.isArray(p.cards) ? p.cards : []) {
    const id = c && typeof c.id === "string" ? c.id : "";
    if (id && !cardIds.includes(id)) cardIds.push(id);
  }
  if (cardIds.length === 0) throw new Error("No card to print.");
  const e = p.encodeOptions || {};
  const gamma = numberIn(e.gamma, 0.2, 5, 1);
  return {
    printerId: p.printerId,
    cardIds,
    sides: oneOf(p.sides, ["both", "front", "back"], "both"),
    flipMode: oneOf(p.flipMode, ["batch", "perCard"], "batch"),
    backOrder: oneOf(p.backOrder, ["reversed", "same"], "reversed"),
    layout: {
      activeRows: Math.round(numberIn((p.layout || {}).activeRows, 480, CARD.HEIGHT, DEFAULT_LAYOUT.activeRows)),
      rowOffset: Math.round(numberIn((p.layout || {}).rowOffset, -80, 80, DEFAULT_LAYOUT.rowOffset))
    },
    encodeOptions: {
      rotation: oneOf(e.rotation, ["cw", "ccw"], "cw"),
      resinBlack: e.resinBlack !== false,
      brightness: numberIn(e.brightness, -100, 100, 0),
      contrast: numberIn(e.contrast, -100, 100, 0),
      gamma: Number(e.gamma) > 0 ? gamma : 1
    }
  };
}

/**
 * Starts (or continues) a job and returns its state once it has actually started.
 * The start runs synchronously up to its first await, so the snapshot returned to the page is
 * never older than the change event the page has already received.
 */
function driveJob(entry, start, snapshotOf) {
  const crashed = (err) => entry.log.log("job-crash", { raw: String(err && err.message ? err.message : err) });
  try {
    Promise.resolve(start(entry.job)).catch(crashed);
  } catch (err) {
    crashed(err);
  }
  return snapshotOf(entry);
}

/** Virtual-printer output holds full badge images: keep only the current job's. */
async function pruneVirtualOutput(root, keepId) {
  let names;
  try {
    names = await fsp.readdir(root);
  } catch {
    return;
  }
  await Promise.all(
    names.filter((n) => n !== keepId).map((n) => fsp.rm(path.join(root, n), { recursive: true, force: true }).catch(() => {}))
  );
}

const faceKey = (cardId, side) => `${cardId}\u0000${side}`;

/**
 * @param {object} deps Electron pieces: { ipcMain, app, dialog, shell, nativeImage, getWindow }
 * @returns {{ isPrinting(): boolean, cancelAndWait(): Promise<void> }}
 */
function registerPrintingIpc({ ipcMain, app, dialog, shell, nativeImage, getWindow }) {
  /** @type {null | { id: string, job: PrintJob, faces: Map<string, Buffer>, log: any, virtualDir: string|null, cardIds: string[], printerId: string }} */
  let active = null;
  let jobCounter = 0;

  const logDir = () => path.join(app.getPath("logs"), "printing");


  function handle(channel, listener) {
    try {
      ipcMain.removeHandler(channel);
    } catch {
      /* ignore */
    }
    ipcMain.handle(channel, listener);
  }

  function snapshotOf(entry) {
    return {
      ...entry.job.snapshot(),
      printerId: entry.printerId,
      virtualOutput: entry.virtualDir !== null
    };
  }

  function publish(entry) {
    const win = getWindow();
    if (win && !win.isDestroyed()) win.webContents.send("printer:jobChange", snapshotOf(entry));
  }

  function requireJob(jobId) {
    if (!active || active.id !== jobId) throw new Error("This print job no longer exists.");
    return active;
  }

  function decodeFace(png) {
    const image = nativeImage.createFromBuffer(png);
    const { width, height } = image.getSize();
    if (image.isEmpty() || width !== CARD.WIDTH || height !== CARD.HEIGHT) {
      throw new PrintImageError("Stored card image is unreadable.");
    }
    return bgraToRgba(image.toBitmap());
  }

  handle("printer:list", async (_, opts) => listPrinters({ includeVirtual: Boolean(opts && opts.includeVirtual) }));

  // Reading the printer's details uses the same USB link as printing: one at a time, and
  // never while cards are printing. A job waits for a read in progress before it starts.
  let infoQueue = Promise.resolve();
  handle("printer:info", async (_, printerId) => {
    if (typeof printerId !== "string" || !printerId) throw new Error("No printer selected.");
    const run = infoQueue.then(async () => {
      if (active && active.job.isBusy()) return null;
      return printerDetails(printerId);
    });
    infoQueue = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  });

  handle("printer:createJob", async (_, payload) => {
    if (active && active.job.isBusy()) {
      const err = new Error("A print job is already running.");
      err.code = "PRINT_BUSY";
      throw err;
    }
    const p = sanitizeJobPayload(payload);
    if (active) active.log.close();

    const id = `job-${Date.now()}-${++jobCounter}`;
    const log = createSessionLog({ dir: logDir(), appVersion: app.getVersion(), platform: process.platform });
    const isVirtual = p.printerId === VIRTUAL_PRINTER_ID;
    const virtualRoot = path.join(app.getPath("userData"), "virtual-printer");
    const virtualDir = isVirtual ? path.join(virtualRoot, id) : null;
    await pruneVirtualOutput(virtualRoot, id);
    log.log("job", {
      cards: p.cardIds.length,
      sides: p.sides,
      flipMode: p.flipMode,
      backOrder: p.backOrder,
      encodeOptions: p.encodeOptions,
      layout: p.layout,
      printer: isVirtual ? "virtual" : "usb"
    });
    if (!isVirtual) void describeUsb().then((usb) => log.log("usb", { devices: usb }));

    const entry = {
      id,
      job: null,
      faces: new Map(),
      log,
      virtualDir,
      cardIds: p.cardIds,
      printerId: p.printerId,
      rows: rowLayout(p.layout)
    };

    const transport = openTransport(p.printerId, {
      log,
      rotation: p.encodeOptions.rotation,
      cardDelayMs: VIRTUAL_CARD_DELAY_MS,
      onVirtualCard: async (rgba) => {
        const snap = entry.job.snapshot();
        const step = snap.steps[snap.current];
        const rank = String(p.cardIds.indexOf(step.cardId) + 1).padStart(3, "0");
        // Show the card as it would look printed: take the rows that land on the card and
        // stretch them back to the card's shape, as the 260 dpi head does.
        const { rows, top } = entry.rows;
        const bgra = cropRows(Buffer.from(bgraToRgba(rgba)), rows, top); // the swap is its own inverse
        const png = nativeImage
          .createFromBitmap(bgra, { width: CARD.WIDTH, height: rows })
          .resize({ width: CARD.WIDTH, height: CARD.HEIGHT, quality: "best" })
          .toPNG();
        await fsp.mkdir(virtualDir, { recursive: true });
        await fsp.writeFile(path.join(virtualDir, `carte-${rank}-${step.side === "front" ? "recto" : "verso"}.png`), png);
      }
    });

    entry.job = new PrintJob({
      id,
      cardIds: p.cardIds,
      steps: planSteps(p.cardIds, p),
      getFace: async (cardId, side) => {
        const png = entry.faces.get(faceKey(cardId, side));
        if (!png) throw new PrintImageError("A card image is missing.");
        return decodeFace(png);
      },
      transport,
      log,
      encodeOptions: p.encodeOptions
    });
    entry.job.on("change", () => publish(entry));
    active = entry;
    return { jobId: id };
  });

  handle("printer:addFace", async (_, payload) => {
    const { jobId, cardId, side, pngBytes } = payload || {};
    const entry = requireJob(jobId);
    if (!entry.cardIds.includes(cardId) || (side !== "front" && side !== "back")) {
      throw new PrintImageError("Unknown card or side.");
    }
    if (!pngBytes || !pngBytes.length) throw new PrintImageError("Empty card image.");
    const source = Buffer.isBuffer(pngBytes)
      ? pngBytes
      : Buffer.from(pngBytes.buffer, pngBytes.byteOffset, pngBytes.byteLength);
    const image = nativeImage.createFromBuffer(source);
    if (image.isEmpty()) throw new PrintImageError("The card image could not be read.");
    const { width, height } = image.getSize();
    if (!aspectOk(width, height)) {
      throw new PrintImageError(`The card image has the wrong shape (${width}x${height}).`);
    }
    // 1. Crop to the card's shape without stretching (scale to cover, centre).
    // 2. Squeeze to the rows the head prints on the card, straight from the full-size image.
    // 3. Centre those rows in the 648-dot line; the rest stays white (it falls off the card).
    const g = coverGeometry(width, height);
    const scale = Math.max(CARD.WIDTH / width, CARD.HEIGHT / height);
    const crop = {
      x: Math.max(0, Math.round(g.cropX / scale)),
      y: Math.max(0, Math.round(g.cropY / scale)),
      width: Math.min(width, Math.round(CARD.WIDTH / scale)),
      height: Math.min(height, Math.round(CARD.HEIGHT / scale))
    };
    crop.width = Math.min(crop.width, width - crop.x);
    crop.height = Math.min(crop.height, height - crop.y);
    const { rows, top } = entry.rows;
    const squeezed = image.crop(crop).resize({ width: CARD.WIDTH, height: rows, quality: "best" });
    const size = squeezed.getSize();
    if (size.width !== CARD.WIDTH || size.height !== rows) {
      throw new PrintImageError(`The card image could not be resized (${size.width}x${size.height}).`);
    }
    const raster = placeRows(squeezed.toBitmap(), rows, top);
    entry.faces.set(
      faceKey(cardId, side),
      nativeImage.createFromBitmap(raster, { width: CARD.WIDTH, height: CARD.HEIGHT }).toPNG()
    );
  });

  const drive = (jobId, start) => driveJob(requireJob(jobId), start, snapshotOf);

  handle("printer:start", async (_, jobId) => {
    await infoQueue;
    return drive(jobId, (job) => job.run());
  });
  handle("printer:continue", async (_, jobId) => {
    await infoQueue;
    return drive(jobId, (job) => job.continueAfterFlip());
  });
  handle("printer:resume", async (_, jobId, opts) => {
    await infoQueue;
    return drive(jobId, (job) => {
      if (opts && opts.acceptRibbon) job.acceptRibbon();
      if (opts && opts.ignoreStatus) job.ignoreStatus();
      return job.resume();
    });
  });
  handle("printer:cancel", async (_, jobId) => {
    const entry = requireJob(jobId);
    entry.job.cancel();
    return snapshotOf(entry);
  });
  handle("printer:discard", async (_, jobId) => {
    if (!active || active.id !== jobId) return null;
    if (active.job.isBusy()) {
      active.job.cancel();
      return snapshotOf(active);
    }
    const snap = snapshotOf(active);
    active.log.close();
    active.faces.clear();
    active = null;
    return snap;
  });

  handle("printer:saveDiagnostics", async () => {
    const logs = await listSessionLogs(logDir());
    if (logs.length === 0) return null;
    const result = await dialog.showSaveDialog({
      title: "Diagnostic",
      defaultPath: path.basename(logs[0]),
      filters: [{ name: "Log", extensions: ["log", "txt"] }]
    });
    if (result.canceled || !result.filePath) return null;
    await fsp.copyFile(logs[0], result.filePath);
    return result.filePath;
  });

  handle("printer:openVirtualOutput", async (_, jobId) => {
    const entry = requireJob(jobId);
    if (entry.virtualDir && fs.existsSync(entry.virtualDir)) await shell.openPath(entry.virtualDir);
  });

  return {
    isPrinting: () => Boolean(active && active.job.isBusy()),
    /** Asks the running job to stop after the current card and resolves once it has. */
    cancelAndWait() {
      if (!active || !active.job.isBusy()) return Promise.resolve();
      const { job } = active;
      return new Promise((resolve) => {
        const check = () => {
          if (!job.isBusy()) {
            job.off("change", onChange);
            resolve();
          }
        };
        const onChange = () => setImmediate(check);
        job.on("change", onChange);
        job.cancel();
        check();
      });
    }
  };
}

module.exports = {
  registerPrintingIpc,
  bgraToRgba,
  aspectOk,
  coverGeometry,
  sanitizeJobPayload,
  driveJob,
  pruneVirtualOutput,
  DEFAULT_LAYOUT,
  rowLayout,
  placeRows,
  cropRows
};
