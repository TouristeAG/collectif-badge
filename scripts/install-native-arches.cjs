#!/usr/bin/env node
/**
 * The USB libraries (`usb`, `koffi`) ship their native code in one optional package per
 * platform and CPU, and npm only installs the one matching the build machine. macOS
 * installers are built for both Intel and Apple Silicon from a single machine, so the other
 * architecture's binaries must be fetched explicitly — otherwise that installer starts fine
 * but reports "USB unavailable".
 *
 * Runs before packaging. Failing to fetch is reported but does not stop the build:
 * scripts/verify-electron-pack.cjs is what refuses an incomplete package.
 */
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const version = (name) =>
  JSON.parse(fs.readFileSync(path.join(root, "node_modules", name, "package.json"), "utf8")).version;

function wanted() {
  if (process.platform !== "darwin") return [];
  const usb = version("usb");
  const koffi = version("koffi");
  return ["x64", "arm64"].flatMap((arch) => [
    `@node-usb/usb-darwin-${arch}@${usb}`,
    `@koromix/koffi-darwin-${arch}@${koffi}`
  ]);
}

const missing = wanted().filter((spec) => {
  const name = spec.slice(0, spec.lastIndexOf("@"));
  return !fs.existsSync(path.join(root, "node_modules", name, "package.json"));
});

if (missing.length === 0) {
  console.log("Native USB binaries: all architectures present.");
} else {
  console.log("Fetching native USB binaries for the other architecture:\n  " + missing.join("\n  "));
  try {
    execFileSync("npm", ["install", "--no-save", "--force", "--no-audit", "--no-fund", ...missing], {
      cwd: root,
      stdio: "inherit",
      shell: process.platform === "win32"
    });
  } catch (err) {
    console.warn("Could not fetch them (offline?). The other architecture's build will lack USB printing.", err.message);
  }
}
