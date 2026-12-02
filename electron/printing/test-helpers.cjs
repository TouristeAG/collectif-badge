/** Shared fixtures for printing tests. Not shipped in the packaged app. */
const W = 1016;
const H = 648;

function solid(r, g, b, a = 255) {
  const p = new Uint8Array(W * H * 4);
  for (let i = 0; i < p.length; i += 4) {
    p[i] = r;
    p[i + 1] = g;
    p[i + 2] = b;
    p[i + 3] = a;
  }
  return p;
}

/** Four colour bands (red, green, blue, black) over a horizontal grey ramp, plus one odd corner pixel. */
function testPattern() {
  const p = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      let rgb;
      if (y < 100) rgb = [255, 0, 0];
      else if (y < 200) rgb = [0, 255, 0];
      else if (y < 300) rgb = [0, 0, 255];
      else if (y < 400) rgb = [0, 0, 0];
      else {
        const v = 40 + Math.floor((x * 215) / (W - 1));
        rgb = [v, v, v];
      }
      p[i] = rgb[0];
      p[i + 1] = rgb[1];
      p[i + 2] = rgb[2];
      p[i + 3] = 255;
    }
  }
  p.set([200, 100, 50, 255], 0);
  return p;
}

function faceBytes(face) {
  return Buffer.concat([...face.setup, face.start, ...face.panels.map((x) => x.bytes), face.end]);
}

module.exports = { W, H, solid, testPattern, faceBytes };

/** Splits a written buffer into command headers ("Ss", "Db;y;128", ...). */
function headersOf(buf) {
  const text = buf.subarray(0, 16).toString("latin1");
  const m = /^\x1bDb;([a-z]);(\d+);/.exec(text);
  if (m) return [`Db;${m[1]};${m[2]}`];
  return buf
    .toString("latin1")
    .split("\r")
    .map((s) => s.replace(/^\x1b/, ""))
    .filter(Boolean);
}

const HEALTHY = { Rtp: "Badgy200", Rfv: "1234", Rr: "YMCKO", "Rco;l": "87" };

/**
 * Scriptable transport. `respond(header, ctx)` returns the reply text, null for silence,
 * or throws to simulate an I/O failure. Default: a healthy printer that acks everything.
 */
function fakeTransport(respond = (h) => (h in HEALTHY ? HEALTHY[h] : "OK")) {
  const t = {
    writes: [],
    headers: [],
    opens: 0,
    closes: 0,
    isOpen: false,
    rx: [],
    respond,
    async open() {
      if (t.failOpen) throw new Error("device not found");
      t.opens++;
      t.isOpen = true;
    },
    async write(buf) {
      if (!t.isOpen) throw new Error("write on closed transport");
      for (const h of headersOf(buf)) {
        const reply = t.respond(h, t);
        t.headers.push(h);
        if (typeof reply === "string") t.rx.push(Buffer.from(reply + "\0", "latin1"));
        else if (Buffer.isBuffer(reply)) t.rx.push(reply); // raw bytes, e.g. a binary status frame
      }
      t.writes.push(buf);
    },
    async read(timeoutMs) {
      if (t.rx.length === 0) await new Promise((r) => setTimeout(r, Math.min(timeoutMs, 30)));
      if (t.rx.length === 0) return Buffer.alloc(0);
      const out = Buffer.concat(t.rx);
      t.rx = [];
      return out;
    },
    async close() {
      t.closes++;
      t.isOpen = false;
    }
  };
  return t;
}

const FAST = { QUERY_MS: 10, SETUP_REPLY_MS: 10, PANEL_REPLY_MS: 20, CARD_DONE_MS: 20, MUTE_CARD_DELAY_MS: 0, MUTE_LAST_CARD_MS: 5, STATUS_MS: 10, CLEAR_MS: 40 };

module.exports.headersOf = headersOf;
module.exports.fakeTransport = fakeTransport;
module.exports.FAST = FAST;
module.exports.HEALTHY = HEALTHY;
