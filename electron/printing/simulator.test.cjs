const test = require("node:test");
const assert = require("node:assert/strict");
const { encodeFace } = require("./encoder.cjs");
const { command, panelCommand } = require("./protocol.cjs");
const { StreamDecoder, decodeFace } = require("./simulator.cjs");
const { testPattern, solid, faceBytes, W, H } = require("./test-helpers.cjs");

function assertClose(actual, expected, tolerance) {
  assert.equal(actual.length, expected.length);
  for (let i = 0; i < actual.length; i++) {
    if (Math.abs(actual[i] - expected[i]) > tolerance) {
      const px = Math.floor(i / 4);
      assert.fail(`pixel (${px % W}, ${Math.floor(px / W)}) channel ${i % 4}: ${actual[i]} vs ${expected[i]}`);
    }
  }
}

test("round-trip: decoded image equals source within quantisation", () => {
  const src = testPattern();
  const { rgba } = decodeFace(faceBytes(encodeFace(src)), "cw");
  assertClose(rgba, src, 2);
  const black = (300 * W + 500) * 4;
  assert.deepEqual(Array.from(rgba.subarray(black, black + 4)), [0, 0, 0, 255]);
});

test("ccw round-trip also restores the source", () => {
  const src = testPattern();
  const { rgba } = decodeFace(faceBytes(encodeFace(src, { rotation: "ccw" })), "ccw");
  assertClose(rgba, src, 2);
});

test("decoding with the wrong rotation does not restore the source", () => {
  const src = testPattern();
  const { rgba } = decodeFace(faceBytes(encodeFace(src, { rotation: "cw" })), "ccw");
  assert.notDeepEqual(Array.from(rgba.subarray(0, 4)), [200, 100, 50, 255]);
});

test("decoder survives arbitrary chunking", () => {
  const bytes = faceBytes(encodeFace(testPattern()));
  const reference = decodeFace(bytes, "cw").rgba;
  for (const size of [1, 7, 4096, 65536]) {
    if (size === 1 && bytes.length > 3_000_000) continue;
    const dec = new StreamDecoder({ rotation: "cw" });
    const cards = [];
    for (let i = 0; i < bytes.length; i += size) {
      for (const ev of dec.push(bytes.subarray(i, i + size))) if (ev.type === "card") cards.push(ev);
    }
    assert.equal(cards.length, 1, `chunk ${size}`);
    assert.deepEqual(cards[0].rgba, reference, `chunk ${size}`);
  }
});

test("a CR byte inside panel data does not end the panel", () => {
  const data = Buffer.alloc(82296, 0x0d);
  const bytes = Buffer.concat([command("Ss"), panelCommand("k", 2, data), command("Se")]);
  const events = new StreamDecoder({ rotation: "cw" }).push(bytes);
  const panel = events.find((e) => e.type === "panel");
  assert.deepEqual(panel.data, data);
  const card = events.find((e) => e.type === "card");
  assert.deepEqual(card.commands, ["Ss", "Db;k;2", "Se"]);
});

test("command list is in order", () => {
  const { commands } = decodeFace(faceBytes(encodeFace(solid(255, 255, 255))), "cw");
  assert.deepEqual(commands, [
    "Pps;0", "Pwr;0", "Pr;ymcko", "Wcb;k;0", "Ss", "Sr",
    "Db;y;128", "Db;m;128", "Db;c;128", "Db;k;2", "Db;o;2", "Se"
  ]);
});

test("two cards in one stream produce two card events", () => {
  const bytes = Buffer.concat([
    faceBytes(encodeFace(solid(255, 0, 0))),
    faceBytes(encodeFace(solid(0, 0, 255)))
  ]);
  const cards = new StreamDecoder({ rotation: "cw" }).push(bytes).filter((e) => e.type === "card");
  assert.equal(cards.length, 2);
  assert.deepEqual(Array.from(cards[0].rgba.subarray(0, 3)), [255, 0, 0]);
  assert.deepEqual(Array.from(cards[1].rgba.subarray(0, 3)), [0, 0, 255]);
});

test("decodeFace throws when the stream holds no complete card", () => {
  assert.throws(() => decodeFace(Buffer.from("\x1bSs\r", "latin1"), "cw"), /no complete card/i);
});
