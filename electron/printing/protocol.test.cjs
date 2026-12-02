const test = require("node:test");
const assert = require("node:assert/strict");
const {
  CARD,
  PANEL_BYTES,
  command,
  panelCommand,
  pack7,
  unpack7,
  pack1,
  unpack1,
  parseReplies
} = require("./protocol.cjs");

test("card geometry and panel sizes", () => {
  assert.deepEqual(CARD, { WIDTH: 1016, HEIGHT: 648, DOTS_PER_LINE: 648, LINES: 1016 });
  assert.deepEqual(PANEL_BYTES, { COLOR: 576072, MONO: 82296 });
});

test("command frames with ESC and CR", () => {
  assert.deepEqual(command("Ss"), Buffer.from([0x1b, 0x53, 0x73, 0x0d]));
});

test("pack7 packs 8 values into 7 bytes, MSB first", () => {
  assert.deepEqual(
    pack7(Uint8Array.of(127, 0, 127, 0, 127, 0, 127, 0)),
    Buffer.from([0xfe, 0x03, 0xf8, 0x0f, 0xe0, 0x3f, 0x80])
  );
});

test("pack7 pads the last byte with zeros", () => {
  assert.deepEqual(pack7(Uint8Array.of(127)), Buffer.from([0xfe]));
  assert.deepEqual(pack7(Uint8Array.of(1, 1)), Buffer.from([0x02, 0x04]));
});

test("pack7 of a full panel is 576072 bytes", () => {
  assert.equal(pack7(new Uint8Array(1016 * 648)).length, 576072);
});

test("pack7/unpack7 round-trip", () => {
  const values = new Uint8Array(1000);
  let seed = 12345;
  for (let i = 0; i < values.length; i++) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    values[i] = seed % 128;
  }
  assert.deepEqual(unpack7(pack7(values), values.length), values);
});

test("pack1 packs MSB first; full panel is 82296 bytes", () => {
  assert.deepEqual(pack1(Uint8Array.of(1, 0, 0, 0, 0, 0, 0, 1, 1)), Buffer.from([0x81, 0x80]));
  assert.equal(pack1(new Uint8Array(1016 * 648)).length, 82296);
});

test("pack1/unpack1 round-trip", () => {
  const bits = Uint8Array.of(1, 1, 0, 1, 0, 0, 1, 0, 1, 0, 1);
  assert.deepEqual(unpack1(pack1(bits), bits.length), bits);
});

test("panelCommand wraps data", () => {
  const b = panelCommand("y", 128, Buffer.from([1, 2]));
  assert.equal(b.subarray(0, 10).toString("latin1"), "\x1bDb;y;128;");
  assert.deepEqual(b.subarray(10), Buffer.from([1, 2, 0x0d]));
});

test("parseReplies splits on NUL and keeps the remainder", () => {
  assert.deepEqual(parseReplies(Buffer.from("OK\0ERR")), {
    replies: ["OK"],
    rest: Buffer.from("ERR")
  });
});

test("parseReplies trims CR/LF and skips empty replies", () => {
  assert.deepEqual(parseReplies(Buffer.from("OK\r\n\0\0YMCKO\0")), {
    replies: ["OK", "YMCKO"],
    rest: Buffer.alloc(0)
  });
});
