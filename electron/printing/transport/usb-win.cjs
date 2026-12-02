/**
 * USB transport for Windows, with no driver to install: Windows binds its built-in
 * usbprint.sys to any USB printer-class device and exposes a device path we can open
 * like a file.
 *
 * Connected devices are found in the registry (reg.exe, no native code); the file I/O
 * uses kernel32 through koffi so a silent read can be cancelled.
 *
 * NOT exercised against a real printer yet, and not runnable on macOS: only the parsing
 * is unit-tested. Windows CI loads this file and lists devices.
 */
const { execFile } = require("node:child_process");

const USBPRINT_GUID = "{28d78fad-5a12-11d1-ae5b-0000f803a8c2}";
const REG_KEY = `HKLM\\SYSTEM\\CurrentControlSet\\Control\\DeviceClasses\\${USBPRINT_GUID}`;
const EVOLIS_VENDOR_ID = 0x0f49;
const CHUNK = 64 * 1024;

const GENERIC_READ = 0x80000000;
const GENERIC_WRITE = 0x40000000;
const FILE_SHARE_READ = 1;
const FILE_SHARE_WRITE = 2;
const OPEN_EXISTING = 3;

function isEvolisDevicePath(devicePath) {
  return /vid_0f49/i.test(String(devicePath));
}

/**
 * Parses `reg query <DeviceClasses\{usbprint}> /s`.
 * A device is connected when its `#\Control` subkey has `Linked = 0x1`.
 */
function parseUsbPrintRegistry(text) {
  const devices = new Map();
  let currentControl = null;
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trimEnd();
    if (/^HKEY_/i.test(line)) {
      currentControl = null;
      const at = line.toLowerCase().indexOf(USBPRINT_GUID + "\\");
      if (at < 0) continue;
      const rel = line.slice(at + USBPRINT_GUID.length + 1);
      const [segment, ...rest] = rel.split("\\");
      if (!/^##\?#USB#/i.test(segment)) continue;
      if (!devices.has(segment)) {
        const ids = /VID_([0-9A-F]{4})&PID_([0-9A-F]{4})/i.exec(segment);
        const parts = segment.split("#");
        devices.set(segment, {
          path: "\\\\?\\" + segment.slice(4),
          vendorId: ids ? parseInt(ids[1], 16) : 0,
          productId: ids ? parseInt(ids[2], 16) : 0,
          serial: parts[5] || "",
          present: false
        });
      }
      if (rest.join("\\").toLowerCase() === "#\\control") currentControl = devices.get(segment);
      continue;
    }
    if (currentControl && /^\s+Linked\s+REG_DWORD\s+0x0*1\s*$/i.test(line)) {
      currentControl.present = true;
    }
  }
  return [...devices.values()];
}

function queryRegistry() {
  return new Promise((resolve) => {
    execFile("reg", ["query", REG_KEY, "/s"], { windowsHide: true, maxBuffer: 8 * 1024 * 1024 }, (err, stdout) => {
      // A missing key (no USB printer was ever plugged in) makes reg exit with 1.
      resolve(err ? "" : String(stdout));
    });
  });
}

async function connectedPrinters() {
  return parseUsbPrintRegistry(await queryRegistry()).filter((d) => d.present && d.vendorId === EVOLIS_VENDOR_ID);
}

async function list() {
  kernel32(); // fail here, with a clear reason, if the native module cannot load
  return (await connectedPrinters()).map((d) => ({
    id: `usb:${d.path}`,
    kind: "usb",
    label: "Evolis",
    vendorId: d.vendorId,
    productId: d.productId,
    serial: d.serial
  }));
}

/** Windows gives us the serial number from the device path; the rest needs the printer to talk. */
async function details(id) {
  const wanted = String(id).replace(/^usb:/, "").toLowerCase();
  const printers = await connectedPrinters();
  const target = printers.find((p) => p.path.toLowerCase() === wanted) || printers[0] || null;
  if (!target) {
    const err = new Error("Printer not found. Is it plugged in and switched on?");
    err.code = "USB_NOT_FOUND";
    throw err;
  }
  return { model: "Evolis", serial: target.serial || null, version: null };
}

async function describe() {
  const all = parseUsbPrintRegistry(await queryRegistry());
  return [
    { usbPrintInterfaces: all.length },
    ...all.map((d) => ({
      vendorId: d.vendorId.toString(16).padStart(4, "0"),
      productId: d.productId.toString(16).padStart(4, "0"),
      hasSerial: Boolean(d.serial),
      present: d.present
    }))
  ];
}

let k32 = null;
/** kernel32 bindings, loaded on demand. */
function kernel32() {
  if (k32) return k32;
  const koffi = require("koffi");
  const lib = koffi.load("kernel32.dll");
  k32 = {
    CreateFileW: lib.func(
      "void* __stdcall CreateFileW(str16 lpFileName, uint32 dwDesiredAccess, uint32 dwShareMode, void* lpSecurityAttributes, uint32 dwCreationDisposition, uint32 dwFlagsAndAttributes, void* hTemplateFile)"
    ),
    WriteFile: lib.func(
      "bool __stdcall WriteFile(void* hFile, const uint8_t* lpBuffer, uint32 nNumberOfBytesToWrite, _Out_ uint32* lpNumberOfBytesWritten, void* lpOverlapped)"
    ),
    ReadFile: lib.func(
      "bool __stdcall ReadFile(void* hFile, _Out_ uint8_t* lpBuffer, uint32 nNumberOfBytesToRead, _Out_ uint32* lpNumberOfBytesRead, void* lpOverlapped)"
    ),
    CancelIoEx: lib.func("bool __stdcall CancelIoEx(void* hFile, void* lpOverlapped)"),
    CloseHandle: lib.func("bool __stdcall CloseHandle(void* hObject)"),
    GetLastError: lib.func("uint32 __stdcall GetLastError()")
  };
  return k32;
}

function isInvalidHandle(h) {
  if (h === null || h === undefined) return true;
  const v = BigInt.asUintN(64, BigInt(h));
  return v === 0n || v === 0xffffffffffffffffn || v === 0xffffffffn;
}

/** Runs a blocking kernel32 call on a worker thread. */
function callAsync(fn, ...args) {
  return new Promise((resolve, reject) => {
    fn.async(...args, (err, res) => (err ? reject(err) : resolve(res)));
  });
}

function open(id, ctx = {}) {
  const log = ctx.log || { log() {} };
  const wantedPath = String(id).replace(/^usb:/, "");
  let handle = null;

  return {
    async open() {
      const api = kernel32();
      const printers = await connectedPrinters();
      const target =
        printers.find((p) => p.path.toLowerCase() === wantedPath.toLowerCase()) || printers[0] || null;
      if (!target) {
        const err = new Error("Printer not found. Is it plugged in and switched on?");
        err.code = "USB_NOT_FOUND";
        throw err;
      }
      const h = api.CreateFileW(
        target.path,
        (GENERIC_READ | GENERIC_WRITE) >>> 0,
        FILE_SHARE_READ | FILE_SHARE_WRITE,
        null,
        OPEN_EXISTING,
        0,
        null
      );
      if (isInvalidHandle(h)) {
        throw new Error(`Could not open the printer (Windows error ${api.GetLastError()}).`);
      }
      handle = h;
      log.log("usb-open", { transport: "usbprint" });
    },

    async write(buf) {
      if (handle === null) throw new Error("USB printer is not open.");
      const api = kernel32();
      for (let offset = 0; offset < buf.length; ) {
        const chunk = buf.subarray(offset, Math.min(offset + CHUNK, buf.length));
        const written = [0];
        const ok = await callAsync(api.WriteFile, handle, chunk, chunk.length, written, null);
        if (!ok || !written[0]) throw new Error("USB write failed: the printer accepted no data.");
        offset += written[0];
      }
    },

    /** A read with no reply would block forever, so it is cancelled after `timeoutMs`. */
    async read(timeoutMs) {
      if (handle === null) throw new Error("USB printer is not open.");
      const api = kernel32();
      const h = handle;
      const buffer = Buffer.alloc(512);
      const got = [0];
      const timer = setTimeout(() => {
        try {
          api.CancelIoEx(h, null);
        } catch {
          /* ignore */
        }
      }, Math.max(1, timeoutMs));
      try {
        const ok = await callAsync(api.ReadFile, h, buffer, buffer.length, got, null);
        return ok && got[0] > 0 ? Buffer.from(buffer.subarray(0, got[0])) : Buffer.alloc(0);
      } finally {
        clearTimeout(timer);
      }
    },

    async close() {
      if (handle === null) return;
      const h = handle;
      handle = null;
      const api = kernel32();
      try {
        api.CancelIoEx(h, null);
      } catch {
        /* ignore */
      }
      api.CloseHandle(h);
    }
  };
}

module.exports = { USBPRINT_GUID, list, describe, details, open, isEvolisDevicePath, parseUsbPrintRegistry };
