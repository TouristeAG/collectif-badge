const test = require("node:test");
const assert = require("node:assert/strict");
const { encodeFace } = require("./encoder.cjs");
const { command } = require("./protocol.cjs");
const { planSteps, PrintJob } = require("./job.cjs");
const { listPrinters, openTransport, describeUsb, VIRTUAL_PRINTER_ID } = require("./transport/index.cjs");
const { isEvolisDevicePath, parseUsbPrintRegistry } = require("./transport/usb-win.cjs");
const { pickPrinterInterface } = require("./transport/usb-mac.cjs");
const { testPattern, solid, faceBytes, FAST } = require("./test-helpers.cjs");

const noLog = { log() {} };

function assertClose(actual, expected, tolerance) {
  assert.equal(actual.length, expected.length);
  for (let i = 0; i < actual.length; i++) {
    if (Math.abs(actual[i] - expected[i]) > tolerance) assert.fail(`byte ${i}: ${actual[i]} vs ${expected[i]}`);
  }
}

async function readAll(t) {
  const chunk = await t.read(20);
  return chunk.toString("latin1");
}

test("virtual transport: a full face round-trips to onVirtualCard", async () => {
  const cards = [];
  const t = openTransport(VIRTUAL_PRINTER_ID, { log: noLog, onVirtualCard: (rgba) => cards.push(rgba), rotation: "cw" });
  await t.open();
  const src = testPattern();
  await t.write(faceBytes(encodeFace(src)));
  await t.close();
  assert.equal(cards.length, 1);
  assertClose(cards[0], src, 2);
});

test("virtual transport answers queries and acknowledges commands", async () => {
  const t = openTransport(VIRTUAL_PRINTER_ID, { log: noLog, onVirtualCard() {} });
  await t.open();
  await t.write(command("Rtp"));
  assert.equal(await readAll(t), "Virtual Badgy200\0");
  await t.write(command("Rr"));
  assert.equal(await readAll(t), "YMCKO\0");
  await t.write(Buffer.concat([command("Ss"), command("Sr")]));
  assert.equal(await readAll(t), "OK\0OK\0");
  assert.equal((await t.read(5)).length, 0, "silent when nothing was sent");
  await t.close();
});

test("virtual transport refuses writes when closed", async () => {
  const t = openTransport(VIRTUAL_PRINTER_ID, { log: noLog, onVirtualCard() {} });
  await assert.rejects(t.write(command("Ss")), /not open/i);
});

test("listPrinters lists the virtual printer first when asked, and not otherwise", async () => {
  const fakeUsb = { list: async () => [{ id: "usb:1", kind: "usb", label: "Badgy200" }] };
  const withVirtual = await listPrinters({ includeVirtual: true, loadUsb: () => fakeUsb });
  assert.deepEqual(withVirtual.printers.map((p) => p.id), [VIRTUAL_PRINTER_ID, "usb:1"]);
  assert.equal(withVirtual.usbAvailable, true);
  assert.equal(withVirtual.usbError, null);
  const without = await listPrinters({ includeVirtual: false, loadUsb: () => fakeUsb });
  assert.deepEqual(without.printers.map((p) => p.id), ["usb:1"]);
});

test("listPrinters reports usbAvailable=false with a reason when the native module fails to load", async () => {
  const res = await listPrinters({
    includeVirtual: true,
    loadUsb: () => {
      throw new Error("Cannot find module '@node-usb/usb-darwin-arm64'");
    }
  });
  assert.equal(res.usbAvailable, false);
  assert.match(res.usbError, /Cannot find module/);
  assert.deepEqual(res.printers.map((p) => p.id), [VIRTUAL_PRINTER_ID]);
});

test("listPrinters reports a reason when listing itself fails", async () => {
  const res = await listPrinters({
    includeVirtual: false,
    loadUsb: () => ({ list: async () => { throw new Error("access denied"); } })
  });
  assert.equal(res.usbAvailable, false);
  assert.match(res.usbError, /access denied/);
  assert.deepEqual(res.printers, []);
});

test("on this platform, the real USB list call resolves without throwing", async () => {
  const res = await listPrinters({ includeVirtual: false });
  assert.ok(Array.isArray(res.printers));
  assert.equal(typeof res.usbAvailable, "boolean");
  if (!res.usbAvailable) assert.ok(res.usbError);
});

test("describeUsb resolves to an array on this platform", async () => {
  assert.ok(Array.isArray(await describeUsb()));
});

test("openTransport rejects an unknown printer id", () => {
  assert.throws(() => openTransport("nope", { log: noLog }), /unknown printer/i);
});

test("isEvolisDevicePath matches vid_0f49 case-insensitively", () => {
  assert.equal(isEvolisDevicePath("\\\\?\\USB#VID_0F49&PID_0A00#123#{28d78fad-5a12-11d1-ae5b-0000f803a8c2}"), true);
  assert.equal(isEvolisDevicePath("\\\\?\\usb#vid_0f49&pid_0a00#123#{28d78fad-5a12-11d1-ae5b-0000f803a8c2}"), true);
  assert.equal(isEvolisDevicePath("\\\\?\\usb#vid_04b8&pid_0005#x#{28d78fad-5a12-11d1-ae5b-0000f803a8c2}"), false);
});

test("parseUsbPrintRegistry finds connected usbprint interfaces and their paths", () => {
  const G = "{28d78fad-5a12-11d1-ae5b-0000f803a8c2}";
  const root = `HKEY_LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Control\\DeviceClasses\\${G}`;
  const text = [
    "",
    `${root}\\##?#USB#VID_0F49&PID_0C00#ABC123#${G}`,
    "    DeviceInstance    REG_SZ    USB\\VID_0F49&PID_0C00\\ABC123",
    "",
    `${root}\\##?#USB#VID_0F49&PID_0C00#ABC123#${G}\\#`,
    "    SymbolicLink    REG_SZ    \\\\?\\USB#VID_0F49&PID_0C00#ABC123#" + G,
    "",
    `${root}\\##?#USB#VID_0F49&PID_0C00#ABC123#${G}\\#\\Control`,
    "    Linked    REG_DWORD    0x1",
    "",
    `${root}\\##?#USB#VID_04B8&PID_0005#OLD#${G}`,
    "    DeviceInstance    REG_SZ    USB\\VID_04B8&PID_0005\\OLD",
    "",
    `${root}\\##?#USB#VID_04B8&PID_0005#OLD#${G}\\#\\Control`,
    "    Linked    REG_DWORD    0x0",
    "",
    `${root}\\##?#USB#VID_0F49&PID_0A00#GONE#${G}`,
    "    DeviceInstance    REG_SZ    USB\\VID_0F49&PID_0A00\\GONE",
    ""
  ].join("\r\n");
  assert.deepEqual(parseUsbPrintRegistry(text), [
    {
      path: `\\\\?\\USB#VID_0F49&PID_0C00#ABC123#${G}`,
      vendorId: 0x0f49,
      productId: 0x0c00,
      serial: "ABC123",
      present: true
    },
    { path: `\\\\?\\USB#VID_04B8&PID_0005#OLD#${G}`, vendorId: 0x04b8, productId: 0x0005, serial: "OLD", present: false },
    { path: `\\\\?\\USB#VID_0F49&PID_0A00#GONE#${G}`, vendorId: 0x0f49, productId: 0x0a00, serial: "GONE", present: false }
  ]);
});

test("pickPrinterInterface chooses the printer-class interface and its bulk endpoints", () => {
  const configurations = [
    {
      configurationValue: 1,
      interfaces: [
        { interfaceNumber: 0, alternates: [{ alternateSetting: 0, interfaceClass: 255, interfaceProtocol: 0, endpoints: [] }] },
        {
          interfaceNumber: 1,
          alternates: [
            { alternateSetting: 0, interfaceClass: 7, interfaceProtocol: 1, endpoints: [{ endpointNumber: 1, direction: "out", type: "bulk" }] },
            {
              alternateSetting: 1,
              interfaceClass: 7,
              interfaceProtocol: 2,
              endpoints: [
                { endpointNumber: 1, direction: "out", type: "bulk" },
                { endpointNumber: 2, direction: "in", type: "bulk" }
              ]
            }
          ]
        }
      ]
    }
  ];
  assert.deepEqual(pickPrinterInterface(configurations), {
    configurationValue: 1,
    interfaceNumber: 1,
    alternateSetting: 1,
    outEndpoint: 1,
    inEndpoint: 2
  });
});

test("pickPrinterInterface reports the classes found when none is a printer", () => {
  const configurations = [
    { configurationValue: 1, interfaces: [{ interfaceNumber: 0, alternates: [{ alternateSetting: 0, interfaceClass: 255, endpoints: [] }] }] }
  ];
  assert.throws(() => pickPrinterInterface(configurations), (err) => err.code === "USB_NOT_PRINTER_CLASS" && /255/.test(err.message));
});

test("PrintJob over the virtual transport prints a 2-card duplex batch end to end", async () => {
  const cards = [];
  const t = openTransport(VIRTUAL_PRINTER_ID, { log: noLog, onVirtualCard: (rgba) => cards.push(rgba), rotation: "cw" });
  const faces = { "a:front": solid(255, 0, 0), "a:back": solid(0, 255, 0), "b:front": solid(0, 0, 255), "b:back": solid(255, 255, 0) };
  const cardIds = ["a", "b"];
  const job = new PrintJob({
    id: "j",
    cardIds,
    steps: planSteps(cardIds, { sides: "both", flipMode: "batch", backOrder: "reversed" }),
    getFace: async (id, side) => faces[`${id}:${side}`],
    transport: t,
    log: noLog,
    encodeOptions: { rotation: "cw" },
    timeouts: FAST
  });
  await job.run();
  assert.equal(job.snapshot().state, "awaitingFlip");
  await job.continueAfterFlip();
  const snap = job.snapshot();
  assert.equal(snap.state, "done");
  assert.equal(snap.mute, false);
  assert.equal(snap.printerInfo.model, "Virtual Badgy200");
  const first = (rgba) => Array.from(rgba.subarray(0, 3));
  assert.deepEqual(cards.map(first), [[255, 0, 0], [0, 0, 255], [255, 255, 0], [0, 255, 0]]);
});

test("usb-mac writeAll throws when the endpoint stalls instead of looping", async () => {
  const { writeAll } = require("./transport/usb-mac.cjs");
  let calls = 0;
  await assert.rejects(
    writeAll(async () => {
      calls++;
      return -1;
    }, Buffer.alloc(10)),
    /stall/i
  );
  assert.equal(calls, 1);
  await assert.rejects(writeAll(async () => 0, Buffer.alloc(10)), /stall/i);
});

test("usb-mac writeAll sends everything across partial writes and chunks", async () => {
  const { writeAll } = require("./transport/usb-mac.cjs");
  const sent = [];
  const data = Buffer.from(Array.from({ length: 200000 }, (_, i) => i % 251));
  await writeAll(async (chunk) => {
    const n = Math.min(chunk.length, 50000);
    sent.push(Buffer.from(chunk.subarray(0, n)));
    return n;
  }, data);
  assert.deepEqual(Buffer.concat(sent), data);
});

test("usb-mac treats a timed-out or cancelled read as silence, and a disconnect as a failure", () => {
  const { isSilentRead } = require("./transport/usb-mac.cjs");
  assert.equal(isSilentRead(new Error("transferIn error: transfer was cancelled")), true);
  assert.equal(isSilentRead(new Error("transferIn error: timed out")), true);
  assert.equal(isSilentRead(new Error("transferIn error: device disconnected")), false);
  assert.equal(isSilentRead(new Error("transferIn error: endpoint stalled")), false);
});

const READY_FRAME = Buffer.from("0000001004000400000000000000000000000000020000", "hex");
const EMPTY_FEEDER_FRAME = Buffer.from("0000001004000400000000000100000000000000020000", "hex");
const LOW_RIBBON_FRAME = Buffer.from("0000001004000400000800000000000000000000020000", "hex");

/** A fake USB layer whose printer answers `Pps;1` with the given status frame. */
function fakeUsb(frameBytes) {
  const { fakeTransport } = require("./test-helpers.cjs");
  const transport = fakeTransport((h) => (h === "Pps;1" ? frameBytes : null));
  return {
    transport,
    details: async () => ({ model: "Evolis Badgy200", serial: "S1", version: "6.02" }),
    open: () => transport
  };
}

test("printerDetails describes the virtual printer without touching USB", async () => {
  const { printerDetails } = require("./transport/index.cjs");
  const d = await printerDetails(VIRTUAL_PRINTER_ID, { loadUsb: () => { throw new Error("no usb"); } });
  assert.deepEqual(d, { model: "Virtual printer", serial: null, version: null, status: { code: "ready", ribbonLow: false } });
});

test("printerDetails reads identity from USB and the state from the printer's status frame", async () => {
  const { printerDetails } = require("./transport/index.cjs");
  const usb = fakeUsb(EMPTY_FEEDER_FRAME);
  const d = await printerDetails("usb:x", { loadUsb: () => usb, statusTimeoutMs: 40 });
  assert.deepEqual(d, { model: "Evolis Badgy200", serial: "S1", version: "6.02", status: { code: "feederEmpty", ribbonLow: false } });
  assert.equal(usb.transport.isOpen, false, "the link is released afterwards");
});

test("printerDetails reports a ready printer and a low ribbon", async () => {
  const { printerDetails } = require("./transport/index.cjs");
  assert.deepEqual((await printerDetails("usb:x", { loadUsb: () => fakeUsb(READY_FRAME), statusTimeoutMs: 40 })).status, { code: "ready", ribbonLow: false });
  assert.deepEqual((await printerDetails("usb:x", { loadUsb: () => fakeUsb(LOW_RIBBON_FRAME), statusTimeoutMs: 40 })).status, { code: "ready", ribbonLow: true });
});

test("printerDetails says unknown when the printer sends no status, and still gives its identity", async () => {
  const { printerDetails } = require("./transport/index.cjs");
  const d = await printerDetails("usb:x", { loadUsb: () => fakeUsb(null), statusTimeoutMs: 20 });
  assert.equal(d.model, "Evolis Badgy200");
  assert.deepEqual(d.status, { code: "unknown", ribbonLow: false });
});
