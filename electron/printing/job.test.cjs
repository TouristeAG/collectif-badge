const test = require("node:test");
const assert = require("node:assert/strict");
const { encodeFace } = require("./encoder.cjs");
const { planSteps, PrintJob, classifyReply, TIMEOUTS } = require("./job.cjs");
const { solid, fakeTransport, faceBytes, FAST, HEALTHY } = require("./test-helpers.cjs");

const fmt = (steps) => steps.map((s) => (s.type === "flip" ? "flip" : `${s.cardId}:${s.side}`));
const FACE = solid(255, 255, 255);
const FACE_BYTES = faceBytes(encodeFace(FACE));

function makeJob(cardIds, planOpts, transport, extra = {}) {
  const events = [];
  const job = new PrintJob({
    id: "job1",
    cardIds,
    steps: planSteps(cardIds, planOpts),
    getFace: async () => FACE,
    transport,
    log: { log: (event, data) => events.push({ event, ...data }) },
    encodeOptions: {},
    timeouts: FAST,
    ...extra
  });
  return { job, events };
}
const BATCH = { sides: "both", flipMode: "batch", backOrder: "reversed" };
const FRONT = { sides: "front", flipMode: "batch", backOrder: "reversed" };
const statuses = (job) => job.snapshot().steps.map((s) => s.status);

test("default timeouts", () => {
  assert.deepEqual(TIMEOUTS, {
    QUERY_MS: 700, SETUP_REPLY_MS: 500, PANEL_REPLY_MS: 20000, CARD_DONE_MS: 120000, MUTE_CARD_DELAY_MS: 0, MUTE_LAST_CARD_MS: 12000, STATUS_MS: 600, CLEAR_MS: 4000
  });
});

test("planSteps batch both reversed", () => {
  assert.deepEqual(fmt(planSteps(["a", "b", "c"], BATCH)),
    ["a:front", "b:front", "c:front", "flip", "c:back", "b:back", "a:back"]);
});

test("planSteps batch both same order", () => {
  assert.deepEqual(fmt(planSteps(["a", "b"], { ...BATCH, backOrder: "same" })),
    ["a:front", "b:front", "flip", "a:back", "b:back"]);
});

test("planSteps perCard", () => {
  assert.deepEqual(fmt(planSteps(["a", "b"], { ...BATCH, flipMode: "perCard" })),
    ["a:front", "flip", "a:back", "b:front", "flip", "b:back"]);
});

test("planSteps single side has no flip", () => {
  assert.deepEqual(fmt(planSteps(["a", "b"], FRONT)), ["a:front", "b:front"]);
  assert.deepEqual(fmt(planSteps(["a", "b"], { ...BATCH, sides: "back" })), ["a:back", "b:back"]);
});

test("happy path: prints fronts, stops at flip, then backs, ends done", async () => {
  const t = fakeTransport();
  const { job } = makeJob(["a", "b"], BATCH, t);
  const states = [];
  job.on("change", (s) => states.push(s.state));
  await job.run();
  assert.equal(job.snapshot().state, "awaitingFlip");
  assert.deepEqual(statuses(job), ["done", "done", "todo", "todo", "todo"]);
  await job.continueAfterFlip();
  assert.equal(job.snapshot().state, "done");
  assert.ok(statuses(job).every((s) => s === "done"));
  assert.ok(states.includes("printing"));
  assert.equal(t.headers.filter((h) => h === "Se").length, 4);
  assert.equal(t.opens, 4);
  assert.equal(t.closes, 4);
});

test("printer info is read once, before the first card", async () => {
  const t = fakeTransport();
  const { job } = makeJob(["a", "b"], FRONT, t);
  await job.run();
  assert.deepEqual(job.snapshot().printerInfo, { model: "Badgy200", firmware: "1234", ribbon: "YMCKO", cardsLeft: "87" });
  assert.equal(job.snapshot().mute, false);
  assert.equal(t.headers.filter((h) => h === "Rtp").length, 1);
});

test("bytes written for one face equal encodeFace output in order", async () => {
  const t = fakeTransport();
  const { job } = makeJob(["a"], FRONT, t);
  await job.run();
  const sent = Buffer.concat(t.writes);
  const idx = sent.indexOf(Buffer.from("\x1bPps;0\r", "latin1"));
  assert.ok(idx >= 0);
  assert.deepEqual(sent.subarray(idx), FACE_BYTES);
});

test("error reply on a panel stops the job, marks the step failed, keeps earlier cards done", async () => {
  let cards = 0;
  const t = fakeTransport((h) => {
    if (h in HEALTHY) return HEALTHY[h];
    if (h === "Ss") cards++;
    if (h === "Db;m;128" && cards === 2) return "ERROR COVER OPEN";
    return "OK";
  });
  const { job } = makeJob(["a", "b", "c"], FRONT, t);
  await job.run();
  const snap = job.snapshot();
  assert.equal(snap.state, "error");
  assert.deepEqual(statuses(job), ["done", "failed", "todo"]);
  assert.deepEqual(snap.error, { code: "cover", raw: "ERROR COVER OPEN" });
  assert.equal(t.isOpen, false, "transport closed after a failure");
  assert.ok(!t.headers.slice(t.headers.lastIndexOf("Db;m;128")).includes("Db;c;128"), "stops sending panels");
});

test("resume retries the failed step and does not reprint done steps", async () => {
  let fail = true;
  const t = fakeTransport((h) => {
    if (h in HEALTHY) return HEALTHY[h];
    if (h === "Db;y;128" && fail && t.headers.filter((x) => x === "Ss").length === 2) return "ERR RIBBON";
    return "OK";
  });
  const { job } = makeJob(["a", "b", "c"], FRONT, t);
  await job.run();
  assert.equal(job.snapshot().error.code, "ribbon");
  fail = false;
  await job.resume();
  assert.equal(job.snapshot().state, "done");
  assert.equal(job.snapshot().error, null);
  // a once, b twice (failed + retried), c once
  assert.equal(t.headers.filter((h) => h === "Ss").length, 4);
  assert.equal(t.headers.filter((h) => h === "Se").length, 3);
});

test("transport throws mid-batch (unplugged): error code io, resume works once it recovers", async () => {
  let unplugged = false;
  let tripped = false;
  const t = fakeTransport((h) => {
    if (unplugged) throw new Error("LIBUSB_ERROR_NO_DEVICE");
    if (h in HEALTHY) return HEALTHY[h];
    if (!tripped && h === "Db;c;128" && t.headers.filter((x) => x === "Se").length === 1) {
      tripped = true;
      unplugged = true;
      throw new Error("LIBUSB_ERROR_NO_DEVICE");
    }
    return "OK";
  });
  const { job } = makeJob(["a", "b"], FRONT, t);
  await job.run();
  assert.equal(job.snapshot().state, "error");
  assert.equal(job.snapshot().error.code, "io");
  assert.match(job.snapshot().error.raw, /NO_DEVICE/);
  assert.deepEqual(statuses(job), ["done", "failed"]);
  unplugged = false;
  await job.resume();
  assert.equal(job.snapshot().state, "done");
});

test("open failing (printer absent) is an io error, not a crash", async () => {
  const t = fakeTransport();
  t.failOpen = true;
  const { job } = makeJob(["a"], FRONT, t);
  await job.run();
  assert.equal(job.snapshot().error.code, "io");
});

test("mute printer: no reply at all, job still completes and says so", async () => {
  const t = fakeTransport(() => null);
  const { job, events } = makeJob(["a", "b"], FRONT, t);
  await job.run();
  const snap = job.snapshot();
  assert.equal(snap.state, "done");
  assert.equal(snap.mute, true);
  assert.equal(snap.printerInfo, null);
  assert.equal(t.headers.filter((h) => h === "Se").length, 2);
  assert.ok(events.some((e) => e.event === "mute"));
});

test("printer that answers queries but never acks commands still completes", async () => {
  const t = fakeTransport((h) => (h in HEALTHY ? HEALTHY[h] : null));
  const { job } = makeJob(["a"], FRONT, t);
  await job.run();
  assert.equal(job.snapshot().state, "done");
  assert.equal(job.snapshot().printerInfo.model, "Badgy200");
});

test("non-OK reply to a setup command does not stop the job", async () => {
  const t = fakeTransport((h) => (h in HEALTHY ? HEALTHY[h] : h === "Pr;ymcko" ? "ERR PARAMETER" : "OK"));
  const { job, events } = makeJob(["a"], FRONT, t);
  await job.run();
  assert.equal(job.snapshot().state, "done");
  assert.ok(events.some((e) => e.event === "setup-warning" && e.raw === "ERR PARAMETER"));
});

test("cancel during a card lets that card finish, then state is cancelled", async () => {
  const t = fakeTransport();
  const { job } = makeJob(["a", "b", "c"], FRONT, t);
  t.respond = (h) => {
    if (h === "Db;m;128") job.cancel();
    return h in HEALTHY ? HEALTHY[h] : "OK";
  };
  await job.run();
  assert.equal(job.snapshot().state, "cancelled");
  assert.deepEqual(statuses(job), ["done", "todo", "todo"]);
  assert.equal(t.headers.filter((h) => h === "Se").length, 1);
});

test("cancel while waiting for the flip cancels immediately; resume picks up the backs", async () => {
  const t = fakeTransport();
  const { job } = makeJob(["a"], BATCH, t);
  await job.run();
  job.cancel();
  assert.equal(job.snapshot().state, "cancelled");
  await job.resume();
  assert.equal(job.snapshot().state, "awaitingFlip");
  await job.continueAfterFlip();
  assert.equal(job.snapshot().state, "done");
});

test("getFace rejecting (bad image) is an image error and nothing is sent", async () => {
  const t = fakeTransport();
  const { job } = makeJob(["a"], FRONT, t, { getFace: async () => { throw new Error("decode failed"); } });
  await job.run();
  assert.equal(job.snapshot().error.code, "image");
  assert.equal(t.writes.length, 0);
});

test("a wrongly sized face is an image error", async () => {
  const t = fakeTransport();
  const { job } = makeJob(["a"], FRONT, t, { getFace: async () => new Uint8Array(12) });
  await job.run();
  assert.equal(job.snapshot().error.code, "image");
});

test("run while already printing is rejected", async () => {
  const t = fakeTransport();
  const { job } = makeJob(["a"], FRONT, t);
  const first = job.run();
  await assert.rejects(job.run(), /already/i);
  await first;
});

test("job logs every write header and raw reply, never panel data or card ids", async () => {
  const t = fakeTransport();
  const { job, events } = makeJob(["person-secret-id"], FRONT, t);
  await job.run();
  const text = JSON.stringify(events);
  assert.ok(text.length < 20000, `log too large: ${text.length}`);
  assert.ok(!text.includes("person-secret-id"));
  assert.ok(events.some((e) => e.event === "write" && e.panel === "y" && e.bytes > 576072));
  assert.ok(events.some((e) => e.event === "reply" && e.raw === "Badgy200"));
  assert.ok(events.some((e) => e.event === "card-start" && e.card === 1 && e.side === "front"));
});

test("classifyReply", () => {
  assert.equal(classifyReply("OK"), null);
  assert.equal(classifyReply("YMCKO"), null);
  assert.equal(classifyReply("ERROR COVER OPEN"), "cover");
  assert.equal(classifyReply("ERR RIBBON ENDED"), "ribbon");
  assert.equal(classifyReply("ERROR FEEDER EMPTY"), "feeder");
  assert.equal(classifyReply("ERR CARD"), "card");
  assert.equal(classifyReply("NO CARD"), "card");
  assert.equal(classifyReply("ERR FOO"), "unknown");
  assert.equal(classifyReply("Error: something"), "unknown");
});

test("a ribbon that is not YMCKO stops before anything is printed; accepting it resumes", async () => {
  const t = fakeTransport((h) => (h === "Rr" ? "KO" : h in HEALTHY ? HEALTHY[h] : "OK"));
  const { job } = makeJob(["a"], FRONT, t);
  await job.run();
  assert.equal(job.snapshot().state, "error");
  assert.deepEqual(job.snapshot().error, { code: "ribbonType", raw: "KO" });
  assert.ok(!t.headers.includes("Ss"), "no card started");
  assert.equal(t.isOpen, false);
  job.acceptRibbon();
  await job.resume();
  assert.equal(job.snapshot().state, "done");
  assert.equal(t.headers.filter((h) => h === "Rr").length, 1, "printer is not queried again");
});

test("an unknown ribbon reply is not blocking when the printer says nothing about it", async () => {
  const t = fakeTransport((h) => (h === "Rr" ? null : h in HEALTHY ? HEALTHY[h] : "OK"));
  const { job } = makeJob(["a"], FRONT, t);
  await job.run();
  assert.equal(job.snapshot().state, "done");
});

test("after an I/O failure, a printer that used to answer but is now silent stops the resume instead of printing blind", async () => {
  let mode = "healthy";
  const t = fakeTransport((h) => {
    if (mode === "unplug") throw new Error("device disconnected");
    if (mode === "stuck") return null; // printer still waiting for the rest of a panel: swallows everything
    return h in HEALTHY ? HEALTHY[h] : "OK";
  });
  const { job } = makeJob(["a", "b"], FRONT, t);
  const original = t.respond;
  t.respond = (h, ctx) => {
    if (mode === "healthy" && h === "Db;m;128" && ctx.headers.filter((x) => x === "Se").length === 1) mode = "unplug";
    return original(h, ctx);
  };
  await job.run();
  assert.equal(job.snapshot().error.code, "io");
  mode = "stuck";
  const sentBefore = t.headers.length;
  await job.resume();
  assert.equal(job.snapshot().state, "error");
  assert.equal(job.snapshot().error.code, "needsRestart");
  assert.ok(!t.headers.slice(sentBefore).includes("Ss"), "no card data sent to a printer in an unknown state");
  mode = "healthy2";
  t.respond = (h) => (h in HEALTHY ? HEALTHY[h] : "OK");
  await job.resume();
  assert.equal(job.snapshot().state, "done");
});

test("printer unplugged during the first queries is queried again on resume", async () => {
  let down = true;
  const t = fakeTransport((h) => {
    if (down && h === "Rfv") throw new Error("device disconnected");
    return h in HEALTHY ? HEALTHY[h] : "OK";
  });
  const { job } = makeJob(["a"], FRONT, t);
  await job.run();
  assert.equal(job.snapshot().error.code, "io");
  down = false;
  await job.resume();
  assert.equal(job.snapshot().state, "done");
  assert.equal(job.snapshot().printerInfo.ribbon, "YMCKO");
});

test("a transport whose reads return empty immediately is polled gently, not in a busy loop", async () => {
  const t = fakeTransport(() => null);
  let reads = 0;
  t.read = async () => {
    reads++;
    return Buffer.alloc(0);
  };
  const { job } = makeJob(["a"], FRONT, t, { timeouts: { ...FAST, QUERY_MS: 100 } });
  await job.run();
  assert.equal(job.snapshot().state, "done");
  assert.ok(reads < 80, `too many reads: ${reads}`);
});

// ── Behaviour learned from the first real Badgy200 prints ─────────────────────

test("binary noise from the printer is not taken for replies: the job runs mute and raises no ribbon alarm", async () => {
  // A real Badgy200 answered every command with a few control bytes (0x10 0x04, 0x04, 0x02).
  const t = fakeTransport(() => "\x10\x04");
  const { job, events } = makeJob(["a"], FRONT, t);
  await job.run();
  const snap = job.snapshot();
  assert.equal(snap.state, "done");
  assert.equal(snap.mute, true);
  assert.equal(snap.printerInfo, null);
  assert.ok(events.some((e) => e.event === "noise" && e.hex === "10 04"));
  assert.ok(!events.some((e) => e.event === "reply"));
});

test("a silent printer is asked one question only, so starting is not delayed", async () => {
  const t = fakeTransport(() => null);
  const { job } = makeJob(["a"], FRONT, t);
  await job.run();
  assert.deepEqual(t.headers.filter((h) => /^R/.test(h)), ["Rtp"]);
});

test("mute printer: no pause between consecutive cards, one settling pause at the end of a run", async () => {
  const t = fakeTransport(() => null);
  const { job, events } = makeJob(["a", "b"], BATCH, t);
  await job.run();
  assert.equal(job.snapshot().state, "awaitingFlip");
  assert.equal(events.filter((e) => e.event === "settle").length, 1, "one pause before the flip, none between a and b");
  await job.continueAfterFlip();
  assert.equal(events.filter((e) => e.event === "settle").length, 2);
});

test("snapshot reports progress within the card being printed", async () => {
  const t = fakeTransport();
  const { job } = makeJob(["a"], FRONT, t);
  const seen = [];
  job.on("change", (s) => seen.push(s.stepProgress));
  await job.run();
  assert.ok(seen.some((p) => p > 0 && p < 1), `no intermediate progress in ${seen}`);
  assert.equal(job.snapshot().stepProgress, 0);
});

// ── Printer status frames (Badgy200 with status reporting on) ────────────────

const statusFrame = ({ information = 0, warning = 0, error = 0 } = {}) => {
  const b = Buffer.alloc(23);
  b.writeUInt32BE(16, 0);
  b.writeUInt32BE(0x04000400, 4);
  b.writeUInt32BE(information, 8);
  b.writeUInt32BE(warning, 12);
  b.writeUInt32BE(error, 16);
  return b;
};
/** A Badgy200-like printer: answers `Pps;1` with a status frame and nothing else, ever. */
const badgy = (words) => fakeTransport((h) => (h === "Pps;1" ? statusFrame(words()) : null));

test("a printer that reports its status is not asked text questions and prints", async () => {
  const t = badgy(() => ({}));
  const { job, events } = makeJob(["a"], FRONT, t);
  await job.run();
  assert.equal(job.snapshot().state, "done");
  assert.ok(!t.headers.some((h) => /^R/.test(h)), "no text query sent");
  assert.equal(t.headers[0], "Pps;1");
  assert.equal(t.headers[1], "Pps;0", "status reporting is switched off before the card, as in the proven sequence");
  assert.ok(events.some((e) => e.event === "status" && e.state === "ready"));
});

test("an empty feeder reported by the printer stops the card before anything is sent; loading cards and resuming prints", async () => {
  let words = { warning: 0x01000000 };
  const t = badgy(() => words);
  const { job } = makeJob(["a"], FRONT, t);
  await job.run();
  const snap = job.snapshot();
  assert.equal(snap.state, "error");
  assert.deepEqual(snap.error, { code: "feeder", raw: "feederEmpty", fromStatus: true });
  assert.ok(!t.headers.includes("Ss"));
  assert.equal(t.isOpen, false);
  words = {};
  await job.resume();
  assert.equal(job.snapshot().state, "done");
});

test("status conditions map to the matching error", async () => {
  for (const [warning, code] of [[0x00020000, "cover"], [0x00010000, "ribbon"], [0x00080000, "ribbon"]]) {
    const { job } = makeJob(["a"], FRONT, badgy(() => ({ warning })));
    await job.run();
    assert.equal(job.snapshot().error.code, code);
  }
});

test("the user can print anyway when the reported status is wrong", async () => {
  const t = badgy(() => ({ warning: 0x01000000 }));
  const { job } = makeJob(["a"], FRONT, t);
  await job.run();
  assert.equal(job.snapshot().state, "error");
  job.ignoreStatus();
  await job.resume();
  assert.equal(job.snapshot().state, "done");
});

test("a busy printer or a low ribbon does not stop the card", async () => {
  const { job } = makeJob(["a"], FRONT, badgy(() => ({ information: 0x00080001 })));
  await job.run();
  assert.equal(job.snapshot().state, "done");
});

// ── Errors the printer reports after a card (seen on a real Badgy200: ribbon error) ──

/** Badgy-like printer whose status changes with the number of status reads so far. */
const badgySeq = (wordsAt) => {
  let reads = 0;
  return fakeTransport((h) => (h === "Pps;1" ? statusFrame(wordsAt(reads++)) : null));
};

test("a ribbon error reported after the card is not announced as a success", async () => {
  // Status read 0: before the card (ready). Read 1: after it (ribbon error during printing).
  const t = badgySeq((n) => (n === 0 ? {} : { error: 0x04000000 }));
  const { job, events } = makeJob(["a", "b"], FRONT, t);
  await job.run();
  const snap = job.snapshot();
  assert.equal(snap.state, "error");
  assert.deepEqual(snap.error, { code: "ribbon", raw: "ribbonError", afterPrint: true });
  assert.deepEqual(statuses(job), ["failed", "todo"]);
  assert.ok(events.some((e) => e.event === "status-after" && e.error === "04000000"));
  assert.equal(t.headers.filter((h) => h === "Ss").length, 1, "the next card is not sent to a printer in error");
});

test("errors after a card map to their cause", async () => {
  for (const [error, code, raw] of [
    [0x08000000, "feeder", "feederError"],
    [0x02000000, "cover", "coverOpen"],
    [0x01000000, "card", "mechanical"],
    [0x00200000, "ribbon", "ribbonEnded"],
    [0x00000001, "unknown", "error"]
  ]) {
    const { job } = makeJob(["a"], FRONT, badgySeq((n) => (n === 0 ? {} : { error })));
    await job.run();
    assert.deepEqual(job.snapshot().error, { code, raw, afterPrint: true });
  }
});

test("a clean status after the card lets the job continue, and every card is checked", async () => {
  const t = badgySeq(() => ({}));
  const { job, events } = makeJob(["a", "b"], FRONT, t);
  await job.run();
  assert.equal(job.snapshot().state, "done");
  assert.equal(events.filter((e) => e.event === "status-after").length, 2);
});

test("after a printer error, resume checks the printer again before sending anything", async () => {
  let broken = true;
  let reads = 0;
  const t = fakeTransport((h) => {
    if (h !== "Pps;1") return null;
    const n = reads++;
    return statusFrame(broken && n >= 1 ? { error: 0x04000000 } : {});
  });
  const { job } = makeJob(["a"], FRONT, t);
  await job.run();
  assert.equal(job.snapshot().error.code, "ribbon");
  const before = t.headers.filter((h) => h === "Ss").length;
  await job.resume();
  assert.equal(job.snapshot().state, "error", "still in error: nothing is sent");
  assert.equal(t.headers.filter((h) => h === "Ss").length, before);
  broken = false;
  await job.resume();
  assert.equal(job.snapshot().state, "done");
});

// ── A latched printer error is acknowledged before a card (seen on a real Badgy200) ──

test("an error left over from an earlier failure is cleared with Scs, then the card prints", async () => {
  let cleared = false;
  const t = fakeTransport((h) => {
    if (h === "Scs") cleared = true;
    return h === "Pps;1" ? statusFrame(cleared ? {} : { error: 0x04000000 }) : null;
  });
  const { job, events } = makeJob(["a"], FRONT, t);
  await job.run();
  assert.equal(job.snapshot().state, "done");
  assert.equal(t.headers.filter((h) => h === "Scs").length, 1);
  assert.ok(t.headers.indexOf("Scs") < t.headers.indexOf("Ss"), "cleared before the card is sent");
  assert.ok(events.some((e) => e.event === "clear-status" && e.cleared === true));
});

test("an error that does not clear still stops the card before anything is sent", async () => {
  const t = fakeTransport((h) => (h === "Pps;1" ? statusFrame({ error: 0x04000000 }) : null));
  const { job } = makeJob(["a"], FRONT, t);
  await job.run();
  assert.equal(job.snapshot().state, "error");
  assert.deepEqual(job.snapshot().error, { code: "ribbon", raw: "ribbonError", fromStatus: true });
  assert.ok(!t.headers.includes("Ss"));
});

test("a clean printer is never sent Scs", async () => {
  const t = badgy(() => ({}));
  const { job } = makeJob(["a"], FRONT, t);
  await job.run();
  assert.ok(!t.headers.includes("Scs"));
});

test("clearing the error does not hide an open cover", async () => {
  let cleared = false;
  const t = fakeTransport((h) => {
    if (h === "Scs") cleared = true;
    return h === "Pps;1" ? statusFrame(cleared ? { warning: 0x00020000 } : { warning: 0x00020000, error: 0x04000000 }) : null;
  });
  const { job } = makeJob(["a"], FRONT, t);
  await job.run();
  assert.equal(job.snapshot().error.code, "cover");
});
