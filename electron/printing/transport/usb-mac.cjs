/**
 * USB transport for macOS (and Linux): talks to the printer-class interface directly
 * through the `usb` package (nusb), so no vendor driver is needed.
 *
 * NOT exercised against a real printer yet: only "lists nothing without error" is verified.
 */
const EVOLIS_VENDOR_ID = 0x0f49;
const PRINTER_CLASS = 7;
const CHUNK = 64 * 1024;
/**
 * Generous on purpose: the printer stops accepting data while it prints a panel, ejects a card
 * or feeds the next one, and that is what paces a batch.
 */
const WRITE_TIMEOUT_MS = 120000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const hex4 = (n) => Number(n).toString(16).padStart(4, "0");

/** Loaded on demand: a missing native binary must never stop the app from starting. */
function lib() {
  return require("usb").usb;
}

function safe(fn, fallback = null) {
  try {
    const v = fn();
    return v === undefined ? fallback : v;
  } catch {
    return fallback;
  }
}

function idOf(device) {
  return `usb:${hex4(device.vendorId)}:${hex4(device.productId)}:${safe(() => device.serialNumber, "") || ""}`;
}

async function evolisDevices() {
  const all = await lib().getDevices();
  return all.filter((d) => safe(() => d.vendorId) === EVOLIS_VENDOR_ID);
}

/**
 * Picks the printer-class interface. Prefers an alternate setting that also has a bulk IN
 * endpoint (bidirectional), so we can read the printer's replies.
 */
function pickPrinterInterface(configurations) {
  const seen = [];
  let best = null;
  for (const cfg of configurations || []) {
    for (const itf of cfg.interfaces || []) {
      for (const alt of itf.alternates || []) {
        seen.push(alt.interfaceClass);
        if (alt.interfaceClass !== PRINTER_CLASS) continue;
        const out = (alt.endpoints || []).find((e) => e.direction === "out" && e.type === "bulk");
        if (!out) continue;
        const inn = (alt.endpoints || []).find((e) => e.direction === "in" && e.type === "bulk");
        const candidate = {
          configurationValue: cfg.configurationValue,
          interfaceNumber: itf.interfaceNumber,
          alternateSetting: alt.alternateSetting,
          outEndpoint: out.endpointNumber,
          inEndpoint: inn ? inn.endpointNumber : null
        };
        if (!best || (best.inEndpoint === null && candidate.inEndpoint !== null)) best = candidate;
      }
    }
  }
  if (!best) {
    const err = new Error(
      `The device has no USB printer-class interface (classes found: ${[...new Set(seen)].join(", ") || "none"}).`
    );
    err.code = "USB_NOT_PRINTER_CLASS";
    throw err;
  }
  return best;
}

/**
 * Sends the whole buffer through `transferOut(chunk) => bytesWritten`.
 * The library reports a stalled endpoint as a negative count: that is a failure, not progress.
 */
async function writeAll(transferOut, buf) {
  for (let offset = 0; offset < buf.length; ) {
    const end = Math.min(offset + CHUNK, buf.length);
    const written = await transferOut(buf.subarray(offset, end));
    if (!(written > 0)) throw new Error("USB write stalled: the printer accepted no data.");
    offset += written;
  }
}

/**
 * A read that simply ran out of time is "the printer said nothing", not a failure. The
 * library cancels the transfer when its timeout expires, so that is how a timeout reads.
 */
function isSilentRead(err) {
  return /time|cancel/i.test(String(err && err.message ? err.message : err));
}

async function list() {
  return (await evolisDevices()).map((d) => ({
    id: idOf(d),
    kind: "usb",
    label: safe(() => d.productName) || "Evolis",
    vendorId: d.vendorId,
    productId: d.productId,
    serial: safe(() => d.serialNumber, "") || ""
  }));
}

/** USB descriptors for the diagnostic log. */
async function describe() {
  const all = await lib().getDevices();
  const out = [{ totalDevices: all.length }];
  for (const d of all) {
    if (safe(() => d.vendorId) !== EVOLIS_VENDOR_ID) continue;
    out.push({
      vendorId: hex4(d.vendorId),
      productId: hex4(d.productId),
      product: safe(() => d.productName),
      manufacturer: safe(() => d.manufacturerName),
      hasSerial: Boolean(safe(() => d.serialNumber)),
      deviceClass: safe(() => d.deviceClass),
      configurations: safe(
        () =>
          d.configurations.map((cfg) => ({
            value: cfg.configurationValue,
            interfaces: cfg.interfaces.map((itf) => ({
              number: itf.interfaceNumber,
              alternates: itf.alternates.map((alt) => ({
                setting: alt.alternateSetting,
                class: alt.interfaceClass,
                subclass: alt.interfaceSubclass,
                protocol: alt.interfaceProtocol,
                endpoints: alt.endpoints.map((e) => `${e.direction}:${e.type}:${e.endpointNumber}`)
              }))
            }))
          })),
        "unreadable"
      )
    });
  }
  return out;
}

/**
 * Who the printer is, from its USB descriptors: the Badgy200 answers no text question.
 * `version` is the device release number. Its state comes from status.cjs.
 */
async function details(id) {
  const devices = await evolisDevices();
  const device = devices.find((d) => idOf(d) === id) || devices[0] || null;
  if (!device) {
    const err = new Error("Printer not found. Is it plugged in and switched on?");
    err.code = "USB_NOT_FOUND";
    throw err;
  }
  const major = safe(() => device.deviceVersionMajor);
  const minor = safe(() => device.deviceVersionMinor, 0);
  const sub = safe(() => device.deviceVersionSubminor, 0);
  return {
    model: safe(() => device.productName) || "Evolis",
    serial: safe(() => device.serialNumber, "") || null,
    version: major === null ? null : `${major}.${minor}${sub}`
  };
}

function open(id, ctx = {}) {
  const log = ctx.log || { log() {} };
  let device = null;
  let choice = null;

  return {
    async open() {
      const devices = await evolisDevices();
      device = devices.find((d) => idOf(d) === id) || devices[0] || null;
      if (!device) {
        const err = new Error("Printer not found. Is it plugged in and switched on?");
        err.code = "USB_NOT_FOUND";
        throw err;
      }
      choice = pickPrinterInterface(device.configurations);
      await device.open();
      try {
        if (safe(() => device.configuration.configurationValue) !== choice.configurationValue) {
          await device.selectConfiguration(choice.configurationValue);
        }
        if (process.platform === "linux") {
          await device.detachKernelDriver(choice.interfaceNumber).catch(() => {});
        }
        await device.claimInterface(choice.interfaceNumber);
        if (choice.alternateSetting !== 0) {
          await device.selectAlternateInterface(choice.interfaceNumber, choice.alternateSetting);
        }
      } catch (err) {
        await device.close().catch(() => {});
        device = null;
        throw err;
      }
      log.log("usb-open", { ...choice });
    },

    async write(buf) {
      if (!device) throw new Error("USB printer is not open.");
      const d = device;
      const endpoint = choice.outEndpoint;
      await writeAll((chunk) => d.nativeTransferOut(endpoint, WRITE_TIMEOUT_MS, chunk), buf);
    },

    async read(timeoutMs) {
      if (!device) throw new Error("USB printer is not open.");
      if (choice.inEndpoint === null) {
        await sleep(Math.max(0, timeoutMs));
        return Buffer.alloc(0);
      }
      try {
        const data = await device.nativeTransferIn(choice.inEndpoint, Math.max(1, Math.round(timeoutMs)), 512);
        return data && data.length ? Buffer.from(data) : Buffer.alloc(0);
      } catch (err) {
        if (isSilentRead(err)) return Buffer.alloc(0);
        throw err;
      }
    },

    async close() {
      if (!device) return;
      const d = device;
      device = null;
      await d.releaseInterface(choice.interfaceNumber).catch(() => {});
      await d.close().catch(() => {});
    }
  };
}

module.exports = {
  EVOLIS_VENDOR_ID,
  list,
  describe,
  details,
  open,
  pickPrinterInterface,
  writeAll,
  isSilentRead
};
