const test = require("node:test");
const assert = require("node:assert/strict");
const { bgraToRgba, aspectOk, coverGeometry, sanitizeJobPayload } = require("./ipc.cjs");

test("bgraToRgba swaps red and blue and keeps alpha", () => {
  assert.deepEqual(bgraToRgba(Buffer.from([1, 2, 3, 4, 5, 6, 7, 8])), Uint8Array.of(3, 2, 1, 4, 7, 6, 5, 8));
});

test("aspectOk accepts card-shaped images and rejects others", () => {
  assert.equal(aspectOk(3424, 2160), true);
  assert.equal(aspectOk(1712, 1080), true);
  assert.equal(aspectOk(1016, 648), true);
  assert.equal(aspectOk(1080, 1080), false);
  assert.equal(aspectOk(648, 1016), false);
  assert.equal(aspectOk(0, 0), false);
});

test("coverGeometry scales uniformly and crops the overflow, never stretching", () => {
  // Export size (85.6 x 54 mm): slightly wider than the raster once the height matches.
  assert.deepEqual(coverGeometry(3424, 2160), { scaledWidth: 1027, scaledHeight: 648, cropX: 5, cropY: 0 });
  assert.deepEqual(coverGeometry(1016, 648), { scaledWidth: 1016, scaledHeight: 648, cropX: 0, cropY: 0 });
  // Slightly too tall: width matches, height overflows.
  assert.deepEqual(coverGeometry(1016, 660), { scaledWidth: 1016, scaledHeight: 660, cropX: 0, cropY: 6 });
});

test("sanitizeJobPayload keeps known values and falls back on defaults", () => {
  const p = sanitizeJobPayload({
    printerId: "virtual",
    cards: [{ id: "a" }, { id: "b" }, { id: "a" }, {}],
    sides: "weird",
    flipMode: "perCard",
    backOrder: "same",
    encodeOptions: { rotation: "ccw", resinBlack: false, brightness: 500, contrast: "x", gamma: 0, extra: 1 }
  });
  assert.deepEqual(p.cardIds, ["a", "b"]);
  assert.equal(p.sides, "both");
  assert.equal(p.flipMode, "perCard");
  assert.equal(p.backOrder, "same");
  assert.deepEqual(p.encodeOptions, { rotation: "ccw", resinBlack: false, brightness: 100, contrast: 0, gamma: 1 });
});

test("sanitizeJobPayload rejects a job with no card or no printer", () => {
  assert.throws(() => sanitizeJobPayload({ printerId: "virtual", cards: [] }), /no card/i);
  assert.throws(() => sanitizeJobPayload({ cards: [{ id: "a" }] }), /printer/i);
});

test("driveJob returns the state after the job has started, not a stale one", async () => {
  const { driveJob } = require("./ipc.cjs");
  const { PrintJob, planSteps } = require("./job.cjs");
  const { fakeTransport, solid, FAST } = require("./test-helpers.cjs");
  const job = new PrintJob({
    id: "j",
    cardIds: ["a"],
    steps: planSteps(["a"], { sides: "front", flipMode: "batch", backOrder: "reversed" }),
    getFace: async () => solid(255, 255, 255),
    transport: fakeTransport(),
    log: { log() {} },
    timeouts: FAST
  });
  const snap = driveJob({ job, log: { log() {} } }, (j) => j.run(), (entry) => entry.job.snapshot());
  assert.equal(snap.state, "printing");
  await new Promise((resolve) => job.on("change", (s) => s.state === "done" && resolve()));
});

test("driveJob reports a start that throws instead of leaving an unhandled rejection", async () => {
  const { driveJob } = require("./ipc.cjs");
  const logged = [];
  const entry = { job: { snapshot: () => ({ state: "idle" }) }, log: { log: (e, d) => logged.push([e, d]) } };
  const snap = driveJob(entry, () => Promise.reject(new Error("nope")), (e) => e.job.snapshot());
  assert.equal(snap.state, "idle");
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(logged[0][0], "job-crash");
});

test("pruneVirtualOutput removes earlier jobs' card images and keeps the current one", async () => {
  const fs = require("node:fs");
  const os = require("node:os");
  const path = require("node:path");
  const { pruneVirtualOutput } = require("./ipc.cjs");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cb-virtual-"));
  for (const id of ["job-1", "job-2", "job-3"]) {
    fs.mkdirSync(path.join(root, id));
    fs.writeFileSync(path.join(root, id, "carte-001-recto.png"), "x");
  }
  await pruneVirtualOutput(root, "job-3");
  assert.deepEqual(fs.readdirSync(root), ["job-3"]);
  await pruneVirtualOutput(path.join(root, "missing"), "x");
});

// ── Print-head geometry (measured on a real Badgy200) ─────────────────────────

test("rowLayout centres the printed rows in the 648-dot line and applies the offset", () => {
  const { rowLayout } = require("./ipc.cjs");
  assert.deepEqual(rowLayout({ activeRows: 562, rowOffset: 0 }), { rows: 562, top: 43 });
  assert.deepEqual(rowLayout({ activeRows: 562, rowOffset: 10 }), { rows: 562, top: 53 });
  assert.deepEqual(rowLayout({ activeRows: 648, rowOffset: 0 }), { rows: 648, top: 0 });
});

test("rowLayout never lets the image leave the raster", () => {
  const { rowLayout } = require("./ipc.cjs");
  assert.deepEqual(rowLayout({ activeRows: 562, rowOffset: 500 }), { rows: 562, top: 86 });
  assert.deepEqual(rowLayout({ activeRows: 562, rowOffset: -500 }), { rows: 562, top: 0 });
});

test("placeRows pastes the squeezed image into a white full-height raster", () => {
  const { placeRows } = require("./ipc.cjs");
  const rows = 4;
  const src = Buffer.alloc(1016 * rows * 4, 7);
  const out = placeRows(src, rows, 2);
  assert.equal(out.length, 1016 * 648 * 4);
  assert.equal(out[0], 255, "row 0 is white");
  assert.equal(out[1016 * 4 * 2], 7, "image starts at row 2");
  assert.equal(out[1016 * 4 * 6 - 1], 7, "image ends with row 5");
  assert.equal(out[1016 * 4 * 6], 255, "row 6 is white again");
});

test("cropRows is the inverse of placeRows", () => {
  const { placeRows, cropRows } = require("./ipc.cjs");
  const src = Buffer.from(Array.from({ length: 1016 * 3 * 4 }, (_, i) => i % 200));
  assert.deepEqual(cropRows(placeRows(src, 3, 100), 3, 100), src);
});

test("sanitizeJobPayload defaults the head geometry to the Badgy200's and bounds it", () => {
  const base = { printerId: "virtual", cards: [{ id: "a" }] };
  assert.deepEqual(sanitizeJobPayload(base).layout, { activeRows: 562, rowOffset: 0 });
  assert.deepEqual(sanitizeJobPayload({ ...base, layout: { activeRows: 600, rowOffset: -12 } }).layout, { activeRows: 600, rowOffset: -12 });
  assert.deepEqual(sanitizeJobPayload({ ...base, layout: { activeRows: 10, rowOffset: 9999 } }).layout, { activeRows: 480, rowOffset: 80 });
});
