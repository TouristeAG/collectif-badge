#!/usr/bin/env node
/**
 * Fail CI if Electron main modules are missing from the checkout or from
 * packaged app.asar. Tag 1.5.0 shipped without firebase-*.cjs and the
 * GitHub installers opened no window.
 */
const fs = require("fs");
const path = require("path");

const REQUIRED = [
  "electron/main.cjs",
  "electron/preload.cjs",
  "electron/chromium-flags.cjs",
  "electron/firebase-auth.cjs",
  "electron/firebase-join.cjs",
  "electron/firebase-people.cjs",
  "electron/printing/ipc.cjs",
  "electron/printing/protocol.cjs",
  "electron/printing/encoder.cjs",
  "electron/printing/simulator.cjs",
  "electron/printing/job.cjs",
  "electron/printing/status.cjs",
  "electron/printing/diagnostics.cjs",
  "electron/printing/transport/index.cjs",
  "electron/printing/transport/simulator.cjs",
  "electron/printing/transport/usb-mac.cjs",
  "electron/printing/transport/usb-win.cjs"
];

/**
 * Native USB binaries a packaged app needs for direct printing, by the folder name
 * electron-builder gives the build ("mac", "mac-arm64", "win-unpacked", ...).
 * They live outside the asar, in app.asar.unpacked.
 */
function nativeBinariesFor(asarPath) {
  const build = path.basename(path.dirname(path.dirname(path.dirname(path.dirname(asarPath)))));
  const inWin = /(^|[\\/])win[^\\/]*[\\/]resources[\\/]app\.asar$/i.test(asarPath);
  if (inWin) {
    const arch = /arm64/i.test(asarPath) ? "arm64" : /ia32/i.test(asarPath) ? "ia32" : "x64";
    return [`node_modules/@node-usb/usb-win32-${arch}-msvc`, `node_modules/@koromix/koffi-win32-${arch}`];
  }
  if (/^mac/.test(build)) {
    const arch = /arm64/.test(build) ? "arm64" : "x64";
    return [`node_modules/@node-usb/usb-darwin-${arch}`, `node_modules/@koromix/koffi-darwin-${arch}`];
  }
  return [];
}

function asarHas(asarPath, rel) {
  const Asar = require("@electron/asar");
  // @electron/asar splits lookups on path.sep: on Windows a "/"-separated nested path
  // ("electron/printing/ipc.cjs") is never found, so also try the native separator.
  const bare = rel.replace(/^\//, "");
  const native = bare.split("/").join(path.sep);
  const variants = [...new Set([rel, bare, `/${bare}`, native, `${path.sep}${native}`])];
  for (const candidate of variants) {
    try {
      Asar.statFile(asarPath, candidate);
      return true;
    } catch {
      /* try next */
    }
  }
  return false;
}

function findAsars(root) {
  const found = [];
  const walk = (dir, depth) => {
    if (depth > 8) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name === "node_modules" || entry.name === ".git") continue;
      const full = path.join(dir, entry.name);
      if (entry.isFile() && entry.name === "app.asar") found.push(full);
      else if (entry.isDirectory()) walk(full, depth + 1);
    }
  };
  walk(root, 0);
  return found;
}

function verifySources() {
  const missing = REQUIRED.filter((rel) => !fs.existsSync(path.join(process.cwd(), rel)));
  if (missing.length) {
    console.error(
      "This git ref is missing Electron modules required at startup:\n  - " +
        missing.join("\n  - ") +
        "\n\nThe GitHub installer will show a dock/taskbar icon and no window.\n" +
        "Commit these files, then tag (or Run workflow from main). Do not release an older tag that lacks them."
    );
    process.exit(1);
  }
  console.log("Electron source modules OK:\n  " + REQUIRED.join("\n  "));
}

function verifyAsar() {
  const Asar = require("@electron/asar");
  const releaseDir = path.join(process.cwd(), "release");
  const asars = findAsars(releaseDir);
  if (!asars.length) {
    console.error("No app.asar found under release/. Packaging did not produce an app.");
    process.exit(1);
  }
  let failed = false;
  for (const asarPath of asars) {
    const listed = Asar.listPackage(asarPath).filter((f) => /electron[\\/].*\.cjs$/.test(f));
    console.log(`${path.relative(process.cwd(), asarPath)} electron/*.cjs:\n  ${listed.join("\n  ") || "(none)"}`);
    const extraDir = path.join(path.dirname(asarPath), "electron-modules");
    if (!asarHas(asarPath, "electron/main.cjs")) {
      failed = true;
      console.error(`electron/main.cjs is not inside ${asarPath} — the app cannot start.`);
    }
    const missing = REQUIRED.filter((rel) => {
      if (asarHas(asarPath, rel)) return false;
      return !fs.existsSync(path.join(extraDir, path.basename(rel)));
    });
    if (missing.length) {
      failed = true;
      console.error(`Missing from asar and electron-modules:\n  - ${missing.join("\n  - ")}`);
    }
    if (Asar.listPackage(asarPath).some((f) => /\.test\.cjs$/.test(f))) {
      failed = true;
      console.error(`Test files were packaged into ${asarPath}.`);
    }
    const unpacked = `${asarPath}.unpacked`;
    const missingNative = nativeBinariesFor(asarPath).filter((rel) => {
      const dir = path.join(unpacked, rel);
      const hasBinary = (d) =>
        fs.existsSync(d) &&
        fs.readdirSync(d, { withFileTypes: true }).some((e) =>
          e.isDirectory() ? hasBinary(path.join(d, e.name)) : e.name.endsWith(".node")
        );
      return !hasBinary(dir);
    });
    if (missingNative.length) {
      failed = true;
      console.error(
        `Native USB binaries missing from ${path.relative(process.cwd(), unpacked)} (direct printing would be unavailable):\n  - ` +
          missingNative.join("\n  - ")
      );
    } else if (nativeBinariesFor(asarPath).length) {
      console.log(`  native USB binaries OK: ${nativeBinariesFor(asarPath).join(", ")}`);
    }
  }
  if (failed) {
    console.error("Packaged app is incomplete. Refusing to publish.");
    process.exit(1);
  }
}

const mode = process.argv[2] || "sources";
if (mode === "asar") verifyAsar();
else if (mode === "sources") verifySources();
else {
  console.error("Usage: node scripts/verify-electron-pack.cjs <sources|asar>");
  process.exit(2);
}
