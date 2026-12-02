const test = require("node:test");
const assert = require("node:assert/strict");
const { parseStatusFrame, describeStatus, readStatus } = require("./status.cjs");
const { fakeTransport } = require("./test-helpers.cjs");

// Captured from a real Badgy200 with an empty card feeder.
const REAL_FRAME = Buffer.from("0000001004000400000000000100000000000000020000", "hex");
const frame = ({ config = 0x04000400, information = 0, warning = 0, error = 0 }) => {
  const b = Buffer.alloc(23);
  b.writeUInt32BE(16, 0);
  b.writeUInt32BE(config, 4);
  b.writeUInt32BE(information, 8);
  b.writeUInt32BE(warning, 12);
  b.writeUInt32BE(error, 16);
  b[20] = 2;
  return b;
};

test("parseStatusFrame reads the four status words of a real frame", () => {
  assert.deepEqual(parseStatusFrame(REAL_FRAME), {
    config: 0x04000400,
    information: 0,
    warning: 0x01000000,
    error: 0
  });
});

test("parseStatusFrame finds a frame inside a stream of repeated frames, even cut at the start", () => {
  const stream = Buffer.concat([REAL_FRAME.subarray(9), REAL_FRAME, REAL_FRAME]);
  assert.equal(parseStatusFrame(stream).warning, 0x01000000);
});

test("parseStatusFrame returns null for text, noise or a truncated frame", () => {
  assert.equal(parseStatusFrame(Buffer.from("OK\0")), null);
  assert.equal(parseStatusFrame(Buffer.from([0x10, 0x04])), null);
  assert.equal(parseStatusFrame(REAL_FRAME.subarray(0, 15)), null);
  assert.equal(parseStatusFrame(Buffer.alloc(0)), null);
});

test("describeStatus: the real frame means feeder empty", () => {
  const s = describeStatus(parseStatusFrame(REAL_FRAME));
  assert.equal(s.state, "feederEmpty");
  assert.equal(s.ribbonLow, false);
  assert.equal(s.blocking, true);
});

test("describeStatus names each condition, most urgent first", () => {
  const state = (words) => describeStatus(parseStatusFrame(frame(words))).state;
  assert.equal(state({}), "ready");
  assert.equal(state({ warning: 0x00020000 }), "coverOpen");
  assert.equal(state({ warning: 0x00010000 }), "noRibbon");
  assert.equal(state({ warning: 0x00008000 }), "noRibbon");
  assert.equal(state({ warning: 0x00080000 }), "ribbonEnded");
  assert.equal(state({ warning: 0x01000000 }), "feederEmpty");
  assert.equal(state({ warning: 0x01000000 | 0x00020000 }), "coverOpen");
  assert.equal(state({ error: 0x01000000 }), "error");
  assert.equal(state({ information: 0x00000080 }), "busy");
  assert.equal(state({ information: 0x00000001 }), "busy");
});

test("describeStatus reports a low ribbon without blocking", () => {
  const s = describeStatus(parseStatusFrame(frame({ information: 0x00080000 })));
  assert.equal(s.state, "ready");
  assert.equal(s.ribbonLow, true);
  assert.equal(s.blocking, false);
});

test("readStatus switches status reporting on and returns the decoded status", async () => {
  const t = fakeTransport((h) => (h === "Pps;1" ? REAL_FRAME : null));
  await t.open();
  const s = await readStatus(t, { timeoutMs: 50 });
  assert.equal(s.state, "feederEmpty");
  assert.deepEqual(t.headers, ["Pps;1"]);
  assert.equal(s.words.warning, 0x01000000);
});

test("readStatus returns null when the printer sends no status frame", async () => {
  const t = fakeTransport(() => "OK");
  await t.open();
  assert.equal(await readStatus(t, { timeoutMs: 30 }), null);
});

test("describeError names what stopped a card", () => {
  const { describeError } = require("./status.cjs");
  assert.equal(describeError(0), null);
  assert.deepEqual(describeError(0x04000000), { code: "ribbon", raw: "ribbonError" });
  assert.deepEqual(describeError(0x00400000), { code: "ribbon", raw: "badRibbon" });
  assert.deepEqual(describeError(0x00200000), { code: "ribbon", raw: "ribbonEnded" });
  assert.deepEqual(describeError(0x08000000), { code: "feeder", raw: "feederError" });
  assert.deepEqual(describeError(0x02000000), { code: "cover", raw: "coverOpen" });
  assert.deepEqual(describeError(0x01000000), { code: "card", raw: "mechanical" });
  assert.deepEqual(describeError(0x00000040), { code: "unknown", raw: "error" });
});
