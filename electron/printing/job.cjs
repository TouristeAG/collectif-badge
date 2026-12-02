/**
 * A print job: the ordered card sides to print, their state, and the conversation with the printer.
 * The transport and the log are injected, so this file never touches USB or the disk.
 */
const { EventEmitter } = require("node:events");
const { command, parseReplies } = require("./protocol.cjs");
const { encodeFace } = require("./encoder.cjs");
const { summariseWrite } = require("./diagnostics.cjs");
const { readStatus, describeError } = require("./status.cjs");

/** What to tell the user when the printer's own status says a card cannot be printed. */
const STATUS_ERRORS = { feederEmpty: "feeder", coverOpen: "cover", noRibbon: "ribbon", ribbonEnded: "ribbon", error: "unknown" };

/** Grouped so they are easy to tune after the first real print. */
const TIMEOUTS = Object.freeze({
  /** Wait for the answer to a status query. */
  QUERY_MS: 700,
  /** Wait for the acknowledgement of a set-up or start command. */
  SETUP_REPLY_MS: 500,
  /** Wait for the acknowledgement of a panel (the printer prints the previous panel first). */
  PANEL_REPLY_MS: 20000,
  /** Wait for the acknowledgement of the end of a card. */
  CARD_DONE_MS: 120000,
  /**
   * Pause between two consecutive cards when the printer never acknowledges anything.
   * None is needed: the printer only accepts the next card's data once it is ready (measured on
   * a Badgy200: panel writes block while the previous panel prints).
   */
  MUTE_CARD_DELAY_MS: 0,
  /**
   * With a silent printer, time left for the last card of a run to finish and come out after
   * its data is sent, before the app says "turn the cards over" or "done".
   */
  MUTE_LAST_CARD_MS: 12000,
  /** Wait for the printer's status frame. */
  STATUS_MS: 600,
  /** Time given to the printer to drop a latched error after `Scs` (about 2 s on a Badgy200). */
  CLEAR_MS: 4000
});

/** A real reply is readable text. Printers also emit stray control bytes, which are not replies. */
function isTextReply(text) {
  return /^[\x20-\x7e]{2,}$/.test(text);
}

const hexOf = (text) => Buffer.from(text, "latin1").toString("hex").replace(/(..)(?=.)/g, "$1 ");

const QUERIES = [
  ["model", "Rtp"],
  ["firmware", "Rfv"],
  ["ribbon", "Rr"],
  ["cardsLeft", "Rco;l"]
];

/**
 * @param {string[]} cardIds
 * @param {{sides: "both"|"front"|"back", flipMode: "batch"|"perCard", backOrder: "reversed"|"same"}} opts
 */
function planSteps(cardIds, opts) {
  const print = (cardId, side) => ({ type: "print", cardId, side });
  if (opts.sides === "front" || opts.sides === "back") {
    return cardIds.map((id) => print(id, opts.sides));
  }
  if (opts.flipMode === "perCard") {
    return cardIds.flatMap((id) => [print(id, "front"), { type: "flip" }, print(id, "back")]);
  }
  const backs = opts.backOrder === "same" ? cardIds : [...cardIds].reverse();
  return [
    ...cardIds.map((id) => print(id, "front")),
    { type: "flip" },
    ...backs.map((id) => print(id, "back"))
  ];
}

/** null when the reply is not an error; otherwise a coarse cause. Keyword-based: exact wording varies by firmware. */
function classifyReply(text) {
  const t = String(text || "").trim().toUpperCase();
  if (!t || t === "OK") return null;
  const isError = /\bERR(OR)?\b/.test(t) || t.startsWith("NO ");
  if (!isError) return null;
  if (t.includes("COVER")) return "cover";
  if (t.includes("RIBBON")) return "ribbon";
  if (t.includes("FEEDER")) return "feeder";
  if (t.includes("CARD")) return "card";
  return "unknown";
}

class PrintStepError extends Error {
  constructor(code, raw, extra) {
    super(raw);
    this.name = "PrintStepError";
    this.code = code;
    this.raw = raw;
    this.extra = extra || null;
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class PrintJob extends EventEmitter {
  constructor({ id, cardIds, steps, getFace, transport, log, encodeOptions, timeouts }) {
    super();
    this.id = id;
    this._cardIds = cardIds;
    this._steps = steps.map((s) => ({ ...s, status: "todo" }));
    this._getFace = getFace;
    this._transport = transport;
    this._log = log || { log() {} };
    this._encodeOptions = encodeOptions || {};
    this._timeouts = { ...TIMEOUTS, ...(timeouts || {}) };
    this._state = "idle";
    this._current = 0;
    this._error = null;
    this._printerInfo = null;
    this._mute = false;
    /** null until known: does the printer acknowledge commands? */
    this._acks = null;
    this._queried = false;
    /** The printer answered at least one query at some point in this job. */
    this._everAnswered = false;
    this._running = false;
    this._cancelRequested = false;
    this._pending = [];
    this._rest = Buffer.alloc(0);
    this._ribbonAccepted = false;
    this._statusIgnored = false;
    /** 0..1 within the card side being printed. */
    this._stepProgress = 0;
  }

  /** The user chose to print although the printer's status says it is not ready. */
  ignoreStatus() {
    this._statusIgnored = true;
  }

  /** The user chose to print although the printer reports a ribbon other than YMCKO. */
  acceptRibbon() {
    this._ribbonAccepted = true;
  }

  snapshot() {
    return {
      id: this.id,
      state: this._state,
      steps: this._steps.map((s) => ({ ...s })),
      current: this._current,
      error: this._error ? { ...this._error } : null,
      printerInfo: this._printerInfo ? { ...this._printerInfo } : null,
      mute: this._mute,
      stepProgress: this._stepProgress
    };
  }

  isBusy() {
    return this._running;
  }

  run() {
    return this._advance();
  }

  continueAfterFlip() {
    if (this._state !== "awaitingFlip") {
      return Promise.reject(new Error("Print job is not waiting for a flip."));
    }
    this._steps[this._current].status = "done";
    return this._advance();
  }

  resume() {
    if (this._state !== "error" && this._state !== "cancelled") {
      return Promise.reject(new Error("Print job cannot be resumed from this state."));
    }
    for (const s of this._steps) if (s.status === "failed") s.status = "todo";
    this._error = null;
    this._cancelRequested = false;
    return this._advance();
  }

  /** Takes effect between two cards, never in the middle of one. */
  cancel() {
    if (this._running) {
      this._cancelRequested = true;
      return;
    }
    if (this._state === "idle" || this._state === "awaitingFlip" || this._state === "error") {
      this._setState("cancelled");
    }
  }

  _setState(state) {
    this._state = state;
    this.emit("change", this.snapshot());
  }

  async _advance() {
    if (this._running) throw new Error("Print job is already running.");
    this._running = true;
    try {
      for (let i = 0; i < this._steps.length; i++) {
        const step = this._steps[i];
        if (step.status === "done") continue;
        if (this._cancelRequested) {
          this._cancelRequested = false;
          this._log.log("cancelled", { atStep: i + 1 });
          this._setState("cancelled");
          return;
        }
        this._current = i;
        if (step.type === "flip") {
          this._log.log("awaiting-flip", { atStep: i + 1 });
          this._setState("awaitingFlip");
          return;
        }
        step.status = "printing";
        this._stepProgress = 0;
        this._setState("printing");
        try {
          const next = this._steps.slice(i + 1).find((s) => s.status !== "done");
          await this._printFace(step, !next || next.type !== "print");
          step.status = "done";
          this._stepProgress = 0;
          this.emit("change", this.snapshot());
        } catch (err) {
          step.status = "failed";
          this._stepProgress = 0;
          this._error =
            err instanceof PrintStepError
              ? { code: err.code, raw: err.raw, ...(err.extra || {}) }
              : { code: "io", raw: String(err && err.message ? err.message : err) };
          // After a lost link or a printer left in an unknown state, ask it again before
          // sending card data on resume.
          if (this._error.code === "io" || this._error.code === "needsRestart") this._queried = false;
          // A manual override is for one attempt only: after a new failure, check again.
          this._statusIgnored = false;
          this._log.log("card-failed", { step: i + 1, ...this._error });
          this._setState("error");
          return;
        }
      }
      this._cancelRequested = false;
      this._log.log("job-done");
      this._setState("done");
    } finally {
      this._running = false;
    }
  }

  /** @param {boolean} lastOfRun no other card follows before a flip or the end of the job */
  async _printFace(step, lastOfRun) {
    const card = this._cardIds.indexOf(step.cardId) + 1;
    let face;
    try {
      face = encodeFace(await this._getFace(step.cardId, step.side), this._encodeOptions);
    } catch (err) {
      throw new PrintStepError("image", String(err && err.message ? err.message : err));
    }
    this._log.log("card-start", { card, side: step.side });
    const t = this._timeouts;
    await this._transport.open();
    try {
      this._pending = [];
      this._rest = Buffer.alloc(0);
      // Ask the printer how it is before every card: an empty feeder or an open cover is far
      // better reported now than discovered as a card that never comes out.
      let status = await readStatus(this._transport, { timeoutMs: t.STATUS_MS });
      if (status && status.words.error !== 0) {
        // After a failed card the printer keeps its error until it is acknowledged, and
        // silently discards every card meanwhile. `Scs` ("clear status") is that acknowledgement;
        // warnings such as an open cover stay raised and are checked right after.
        await this._send(command("Scs"));
        const deadline = Date.now() + t.CLEAR_MS;
        while (status && status.words.error !== 0 && Date.now() < deadline) {
          await sleep(Math.min(300, Math.max(5, t.CLEAR_MS / 8)));
          status = (await readStatus(this._transport, { timeoutMs: t.STATUS_MS })) || status;
        }
        this._log.log("clear-status", { cleared: status.words.error === 0 });
      }
      if (status) {
        const hex = (n) => n.toString(16).padStart(8, "0");
        this._log.log("status", {
          state: status.state,
          ribbonLow: status.ribbonLow,
          information: hex(status.words.information),
          warning: hex(status.words.warning),
          error: hex(status.words.error)
        });
        // A printer that speaks this status language answers no text question (measured).
        this._statusCapable = true;
        this._queried = true;
        this._mute = true;
        this._acks = false;
        if (status.blocking && !this._statusIgnored) {
          const failure = status.state === "error" ? describeError(status.words.error) : null;
          throw new PrintStepError(
            failure ? failure.code : STATUS_ERRORS[status.state] || "unknown",
            failure ? failure.raw : status.state,
            { fromStatus: true }
          );
        }
      }
      if (!this._queried) await this._queryPrinter();
      const ribbon = this._printerInfo && this._printerInfo.ribbon;
      if (ribbon && !this._ribbonAccepted && !/ymcko/i.test(ribbon)) {
        // Colour panels on a monochrome ribbon would waste the card: ask before sending anything.
        throw new PrintStepError("ribbonType", ribbon);
      }

      for (const cmd of face.setup) {
        await this._send(cmd);
        if (this._mute || this._acks === false) continue;
        const reply = await this._readReply(t.SETUP_REPLY_MS);
        if (this._acks === null) {
          this._acks = reply !== null;
          if (!this._acks) this._log.log("no-acks", { note: "printer answers queries but does not acknowledge commands" });
        }
        if (reply !== null && classifyReply(reply)) this._log.log("setup-warning", { raw: reply });
      }

      await this._send(face.start);
      await this._expectOk(2, t.SETUP_REPLY_MS);

      for (let p = 0; p < face.panels.length; p++) {
        await this._send(face.panels[p].bytes);
        await this._expectOk(1, t.PANEL_REPLY_MS);
        this._stepProgress = (p + 1) / (face.panels.length + 1);
        this.emit("change", this.snapshot());
      }

      await this._send(face.end);
      if (this._acks) {
        await this._expectOk(1, t.CARD_DONE_MS);
      } else {
        // A silent printer cannot say when the card is out. Between cards its own flow control
        // paces us; after the last card of a run, leave it time to finish before moving on.
        const pause = lastOfRun ? t.MUTE_LAST_CARD_MS : t.MUTE_CARD_DELAY_MS;
        if (lastOfRun) this._log.log("settle", { ms: pause });
        if (pause > 0) await sleep(pause);
        await this._expectOk(1, 0);
      }
      if (this._statusCapable) {
        // The printer cannot tell us it failed while it prints, but its status says so
        // afterwards: never announce a card that ended in a ribbon error or a jam.
        const after = await readStatus(this._transport, { timeoutMs: t.STATUS_MS });
        if (after) {
          const hex = (n) => n.toString(16).padStart(8, "0");
          this._log.log("status-after", {
            state: after.state,
            information: hex(after.words.information),
            warning: hex(after.words.warning),
            error: hex(after.words.error)
          });
          const failure = describeError(after.words.error);
          if (failure) throw new PrintStepError(failure.code, failure.raw, { afterPrint: true });
        }
      }
      this._log.log("card-done", { card, side: step.side });
    } finally {
      try {
        await this._transport.close();
      } catch (err) {
        this._log.log("close-failed", { raw: String(err && err.message ? err.message : err) });
      }
    }
  }

  async _queryPrinter() {
    const info = {};
    let answered = 0;
    for (const [key, text] of QUERIES) {
      await this._send(command(text));
      const reply = await this._readReply(this._timeouts.QUERY_MS);
      info[key] = reply;
      if (reply !== null) answered++;
      // A printer that ignores the first question ignores them all: do not hold up the print.
      if (answered === 0) break;
    }
    if (answered === 0 && this._everAnswered) {
      // It answered earlier in this job and is silent now: most likely it is still waiting for
      // the rest of an interrupted panel and would swallow a new card as pixel data.
      throw new PrintStepError(
        "needsRestart",
        "The printer stopped answering after an interruption. Switch it off and on, then resume."
      );
    }
    this._queried = true;
    if (answered === 0) {
      this._mute = true;
      this._acks = false;
      this._log.log("mute", { note: "printer answered no query; printing at a fixed pace" });
    } else {
      this._everAnswered = true;
      this._mute = false;
      this._printerInfo = info;
    }
    this.emit("change", this.snapshot());
  }

  async _send(buf) {
    this._log.log("write", summariseWrite(buf));
    await this._transport.write(buf);
  }

  /** Reads up to `count` acknowledgements; throws on an error reply. Silence is not an error. */
  async _expectOk(count, timeoutMs) {
    if (!this._acks && timeoutMs > 0) timeoutMs = 0;
    for (let i = 0; i < count; i++) {
      const reply = await this._readReply(timeoutMs);
      if (reply === null) {
        if (timeoutMs > 0) this._log.log("ack-timeout", { waitedMs: timeoutMs });
        return;
      }
      const code = classifyReply(reply);
      if (code) throw new PrintStepError(code, reply);
    }
  }

  /** Next printer reply, or null after `timeoutMs` of silence. `0` polls once. */
  async _readReply(timeoutMs) {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      if (this._pending.length > 0) {
        const reply = this._pending.shift();
        if (!isTextReply(reply)) {
          this._log.log("noise", { hex: hexOf(reply) });
          continue;
        }
        this._log.log("reply", { raw: reply });
        return reply;
      }
      const remaining = deadline - Date.now();
      const chunk = await this._transport.read(Math.max(0, remaining));
      if (chunk && chunk.length > 0) {
        const parsed = parseReplies(Buffer.concat([this._rest, chunk]));
        this._rest = parsed.rest;
        this._pending.push(...parsed.replies);
        continue;
      }
      const left = deadline - Date.now();
      if (left <= 0) return null;
      // A transport may return "nothing" at once (stalled endpoint, failed read): never spin.
      await sleep(Math.min(20, left));
    }
  }
}

module.exports = { TIMEOUTS, planSteps, classifyReply, isTextReply, PrintJob, PrintStepError };
