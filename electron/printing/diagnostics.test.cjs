const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { command, panelCommand } = require("./protocol.cjs");
const { createSessionLog, summariseWrite, listSessionLogs, MAX_LOGS } = require("./diagnostics.cjs");

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "cb-print-log-"));

test("summariseWrite never includes panel data", () => {
  const s = JSON.stringify(summariseWrite(panelCommand("y", 128, Buffer.alloc(576072, 0x55))));
  assert.ok(s.length < 200);
  assert.ok(s.includes('"panel":"y"'));
  assert.ok(s.includes('"bytes":576083'));
});

test("summariseWrite lists plain commands", () => {
  assert.deepEqual(summariseWrite(Buffer.concat([command("Ss"), command("Sr")])), {
    commands: ["Ss", "Sr"]
  });
});

test("log writes one JSON line per event with a timestamp", () => {
  const dir = tmp();
  const log = createSessionLog({ dir, appVersion: "9.9.9", platform: "test" });
  log.log("hello", { a: 1 });
  log.close();
  const lines = fs.readFileSync(log.path, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.equal(lines[0].event, "session");
  assert.equal(lines[0].appVersion, "9.9.9");
  assert.equal(lines[1].event, "hello");
  assert.equal(lines[1].a, 1);
  assert.ok(!Number.isNaN(Date.parse(lines[1].t)));
  assert.match(path.basename(log.path), /^print-\d{8}-\d{6}.*\.log$/);
});

test("logging after close or into a missing directory never throws", () => {
  const log = createSessionLog({ dir: path.join(tmp(), "a", "b"), appVersion: "1", platform: "test" });
  log.close();
  assert.doesNotThrow(() => log.log("late"));
});

test("only the most recent logs are kept", async () => {
  const dir = tmp();
  for (let i = 0; i < MAX_LOGS + 5; i++) {
    const name = `print-20260101-0000${String(i).padStart(2, "0")}.log`;
    fs.writeFileSync(path.join(dir, name), "{}\n");
  }
  createSessionLog({ dir, appVersion: "1", platform: "test" }).close();
  const logs = await listSessionLogs(dir);
  assert.equal(logs.length, MAX_LOGS);
  assert.equal(MAX_LOGS, 20);
  assert.ok(!logs.some((p) => p.endsWith("print-20260101-000000.log")));
  assert.ok(logs[0] > logs[1], "newest first");
});
