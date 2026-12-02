/**
 * Picks how bytes reach the printer: USB (per platform) or the virtual printer.
 * Native USB modules are loaded lazily and their failure is reported, never thrown.
 */
const { createVirtualTransport } = require("./simulator.cjs");
const { readStatus } = require("../status.cjs");

const VIRTUAL_PRINTER_ID = "virtual";
const VIRTUAL_PRINTER = Object.freeze({ id: VIRTUAL_PRINTER_ID, kind: "virtual", label: "Virtual printer" });

function defaultLoadUsb() {
  return process.platform === "win32" ? require("./usb-win.cjs") : require("./usb-mac.cjs");
}

const message = (err) => String(err && err.message ? err.message : err);

/**
 * @returns {Promise<{ printers: object[], usbAvailable: boolean, usbError: string|null }>}
 */
async function listPrinters({ includeVirtual = false, loadUsb = defaultLoadUsb } = {}) {
  const printers = includeVirtual ? [{ ...VIRTUAL_PRINTER }] : [];
  try {
    printers.push(...(await loadUsb().list()));
    return { printers, usbAvailable: true, usbError: null };
  } catch (err) {
    return { printers, usbAvailable: false, usbError: message(err) };
  }
}

/** @returns a transport: { open, write, read, close } */
function openTransport(printerId, ctx = {}, { loadUsb = defaultLoadUsb } = {}) {
  if (printerId === VIRTUAL_PRINTER_ID) return createVirtualTransport(ctx);
  if (typeof printerId === "string" && printerId.startsWith("usb:")) return loadUsb().open(printerId, ctx);
  throw new Error(`Unknown printer: ${printerId}`);
}

/**
 * Who the printer is (USB descriptors) and how it is (its own status frame).
 * @returns {Promise<{ model: string, serial: string|null, version: string|null,
 *   status: { code: "ready"|"busy"|"feederEmpty"|"coverOpen"|"noRibbon"|"ribbonEnded"|"error"|"unknown", ribbonLow: boolean } }>}
 */
async function printerDetails(printerId, { loadUsb = defaultLoadUsb, statusTimeoutMs } = {}) {
  if (printerId === VIRTUAL_PRINTER_ID) {
    return { model: VIRTUAL_PRINTER.label, serial: null, version: null, status: { code: "ready", ribbonLow: false } };
  }
  const usb = loadUsb();
  const identity = await usb.details(printerId);
  let status = { code: "unknown", ribbonLow: false };
  try {
    const transport = usb.open(printerId, {});
    await transport.open();
    try {
      const read = await readStatus(transport, statusTimeoutMs ? { timeoutMs: statusTimeoutMs } : undefined);
      if (read) status = { code: read.state, ribbonLow: read.ribbonLow };
    } finally {
      await transport.close().catch(() => {});
    }
  } catch {
    /* the state is a bonus: the identity is still worth showing */
  }
  return { model: identity.model, serial: identity.serial, version: identity.version, status };
}

/** USB descriptors for the diagnostic log; never throws. */
async function describeUsb({ loadUsb = defaultLoadUsb } = {}) {
  try {
    return await loadUsb().describe();
  } catch (err) {
    return [{ error: message(err) }];
  }
}

module.exports = { VIRTUAL_PRINTER_ID, listPrinters, openTransport, describeUsb, printerDetails };
