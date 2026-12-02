const test = require("node:test");
const assert = require("node:assert/strict");
const {
  DEFAULT_ENCODE_OPTIONS,
  rotateToPortrait,
  separate,
  encodeFace
} = require("./encoder.cjs");

const W = 1016;
const H = 648;
const solid = (r, g, b, a = 255) => {
  const p = new Uint8Array(W * H * 4);
  for (let i = 0; i < p.length; i += 4) {
    p[i] = r;
    p[i + 1] = g;
    p[i + 2] = b;
    p[i + 3] = a;
  }
  return p;
};
const sep = (rgba, opts = {}) =>
  separate(rotateToPortrait(rgba, "cw"), { ...DEFAULT_ENCODE_OPTIONS, ...opts });
const all = (arr, v) => arr.every((x) => x === v);

test("white card: no ink, full varnish", () => {
  const s = sep(solid(255, 255, 255));
  assert.ok(all(s.y, 0) && all(s.m, 0) && all(s.c, 0) && all(s.k, 0));
  assert.ok(all(s.o, 1));
});

test("pure red: full yellow and magenta, no cyan", () => {
  const s = sep(solid(255, 0, 0));
  assert.ok(all(s.y, 127) && all(s.m, 127) && all(s.c, 0) && all(s.k, 0));
});

test("mid grey maps to mid dye on all three colours", () => {
  const s = sep(solid(128, 128, 128));
  assert.ok(all(s.y, 63) && all(s.m, 63) && all(s.c, 63) && all(s.k, 0));
});

test("pure black goes to resin only", () => {
  const s = sep(solid(0, 0, 0));
  assert.ok(all(s.k, 1) && all(s.y, 0) && all(s.m, 0) && all(s.c, 0));
});

test("resinBlack off: black is full y, m, c and k stays 0", () => {
  const s = sep(solid(0, 0, 0), { resinBlack: false });
  assert.ok(all(s.k, 0) && all(s.y, 127) && all(s.m, 127) && all(s.c, 127));
});

test("transparent pixels print as white", () => {
  const s = sep(solid(0, 0, 0, 0));
  assert.ok(all(s.y, 0) && all(s.m, 0) && all(s.c, 0) && all(s.k, 0));
});

test("half-transparent black is composited on white, not sent to resin", () => {
  const s = sep(solid(0, 0, 0, 128));
  assert.ok(all(s.k, 0));
  assert.ok(s.c[0] > 55 && s.c[0] < 70);
});

test("near-black text stays resin whatever the colour settings", () => {
  const s = sep(solid(10, 10, 10), { brightness: 60, contrast: -40, gamma: 2 });
  assert.ok(all(s.k, 1) && all(s.y, 0));
});

test("brightness lightens colours", () => {
  const base = sep(solid(100, 100, 100)).c[0];
  const lighter = sep(solid(100, 100, 100), { brightness: 30 }).c[0];
  assert.ok(lighter < base);
});

test("cw rotation moves source (0,0) to (647,0); ccw moves it to (0,1015)", () => {
  const src = solid(255, 255, 255);
  src.set([1, 2, 3, 255], 0);
  const at = (buf, x, y) => Array.from(buf.subarray((y * 648 + x) * 4, (y * 648 + x) * 4 + 3));
  assert.deepEqual(at(rotateToPortrait(src, "cw"), 647, 0), [1, 2, 3]);
  assert.deepEqual(at(rotateToPortrait(src, "ccw"), 0, 1015), [1, 2, 3]);
});

test("rotation output is 648 x 1016", () => {
  assert.equal(rotateToPortrait(solid(0, 0, 0), "cw").length, 648 * 1016 * 4);
});

test("encodeFace panel sizes and order", () => {
  const f = encodeFace(solid(255, 255, 255));
  assert.deepEqual(f.panels.map((p) => p.name), ["y", "m", "c", "k", "o"]);
  assert.equal(f.panels[0].bytes.length, "\x1bDb;y;128;".length + 576072 + 1);
  assert.equal(f.panels[3].bytes.length, "\x1bDb;k;2;".length + 82296 + 1);
  assert.equal(
    Buffer.concat(f.setup).toString("latin1"),
    "\x1bPps;0\r\x1bPwr;0\r\x1bPr;ymcko\r\x1bWcb;k;0\r"
  );
  assert.equal(f.start.toString("latin1"), "\x1bSs\r\x1bSr\r");
  assert.equal(f.end.toString("latin1"), "\x1bSe\r");
});

test("encodeFace overlay panel is all ones", () => {
  const o = encodeFace(solid(255, 255, 255)).panels[4].bytes;
  const data = o.subarray("\x1bDb;o;2;".length, o.length - 1);
  assert.ok(data.every((b) => b === 0xff));
});

test("wrong image size throws PrintImageError", () => {
  assert.throws(() => encodeFace(new Uint8Array(100)), { name: "PrintImageError" });
});
