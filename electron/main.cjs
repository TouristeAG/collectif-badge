const path = require("path");
const electron = require("electron");
const { app, BrowserWindow, dialog, ipcMain, nativeImage, nativeTheme, shell } = electron;
require(path.join(__dirname, "chromium-flags.cjs")).mainProcessApply(app);
const fs = require("fs/promises");
const os = require("os");
const fssync = require("fs");
const http = require("http");
const https = require("https");

/** When launched from Finder, main-process errors are invisible — log for diagnosis. */
const MAIN_CRASH_LOG =
  process.platform === "darwin"
    ? path.join(os.homedir(), "Library", "Logs", "CollectifBadge-main.log")
    : process.platform === "win32"
      ? path.join(process.env.LOCALAPPDATA || os.tmpdir(), "CollectifBadge-main.log")
      : path.join(os.tmpdir(), "CollectifBadge-main.log");
function logMainCrash(label, err) {
  const body = err && err.stack ? err.stack : String(err);
  const line = `${new Date().toISOString()} [${label}]\n${body}\n\n`;
  try {
    fssync.appendFileSync(MAIN_CRASH_LOG, line);
  } catch {
    /* ignore */
  }
}
process.on("uncaughtException", (err) => {
  logMainCrash("uncaughtException", err);
});
process.on("unhandledRejection", (reason) => {
  logMainCrash(
    "unhandledRejection",
    reason instanceof Error ? reason : new Error(String(reason))
  );
});
logMainCrash(
  "startup",
  new Error(
    `packaged=${app.isPackaged} dirname=${__dirname} resources=${process.resourcesPath || ""} exec=${process.execPath}`
  )
);

function requireElectronModule(name) {
  const candidates = [
    path.join(__dirname, name),
    process.resourcesPath ? path.join(process.resourcesPath, "electron-modules", name) : null
  ].filter(Boolean);
  let lastErr = null;
  for (const candidate of candidates) {
    try {
      return require(candidate);
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error(`Cannot find Electron module ${name}`);
}

let firebaseAuth = null;
let firebasePeople = null;
let firebaseJoin = null;
try {
  firebaseAuth = requireElectronModule("firebase-auth.cjs");
  firebasePeople = requireElectronModule("firebase-people.cjs");
  firebaseJoin = requireElectronModule("firebase-join.cjs");
} catch (err) {
  // Never abort startup: a missing Firebase module used to leave the dock/taskbar
  // icon alive with no window (require ran before createWindow).
  logMainCrash("requireFirebase", err);
}

function requireFirebase(mod, name) {
  if (!mod) {
    throw new Error(`NoctuList connection is unavailable (${name}). Reinstall Collectif Badgé.`);
  }
  return mod;
}

const isDev = !app.isPackaged;
const UPDATE_METADATA_URL =
  "https://raw.githubusercontent.com/TouristeAG/collectif-badge/main/version.json";
const UPDATE_FALLBACK_URL = "https://github.com/TouristeAG/collectif-badge/releases/latest";

let updateStatusCache = {
  checkedAt: null,
  currentVersion: app.getVersion(),
  latestVersion: null,
  updateAvailable: false,
  mandatory: false,
  minRequiredVersion: null,
  releaseUrl: UPDATE_FALLBACK_URL,
  notes: "",
  error: ""
};

/** @type {Electron.BrowserWindow | null} */
let mainWindow = null;

/** Printing bridge (electron/printing/ipc.cjs); null when it could not be loaded. */
let printing = null;

/** Main-process dialogs follow the system language: French, otherwise English. */
function tr(fr, en) {
  let locale = "fr";
  try {
    locale = app.getLocale() || "fr";
  } catch {
    /* before ready */
  }
  return locale.toLowerCase().startsWith("fr") ? fr : en;
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 640,
    minHeight: 700,
    title: "Collectif Badgé",
    // Matches the renderer page colour (Sunset Mist) so the window never flashes.
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#0a1018" : "#f4f7fb",
    show: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      // Electron 28+ defaults to sandbox: true; combined with file:// + Vite bundles this often
      // kills the renderer immediately, then window-all-closed quits the app on macOS.
      sandbox: false
    }
  });
  mainWindow = win;
  win.center();
  win.show();
  win.focus();
  win.on("closed", () => {
    if (mainWindow === win) mainWindow = null;
  });

  // Closing the window quits the app. If cards are printing, ask first, then stop cleanly
  // after the card in progress so no card is left half printed.
  let closeConfirmed = false;
  win.on("close", (event) => {
    if (closeConfirmed || !printing || !printing.isPrinting()) return;
    event.preventDefault();
    // Asynchronous on purpose: a blocking dialog could stall the card being sent to the printer.
    void dialog
      .showMessageBox(win, {
      type: "warning",
      buttons: [
        tr("Continuer l'impression", "Keep printing"),
        tr("Quitter après la carte en cours", "Quit after the current card")
      ],
      defaultId: 0,
      cancelId: 0,
      message: tr("Une impression est en cours.", "Cards are being printed."),
      detail: tr(
        "Si vous quittez, l'impression s'arrêtera une fois la carte en cours terminée.",
        "If you quit, printing stops once the current card is finished."
      )
      })
      .then(({ response }) => {
        if (response !== 1) return undefined;
        return printing.cancelAndWait().then(() => {
          closeConfirmed = true;
          if (!win.isDestroyed()) win.close();
        });
      })
      .catch((err) => logMainCrash("close-during-print", err));
  });

  win.webContents.on("did-fail-load", (_event, code, desc, url, isMainFrame) => {
    if (!isMainFrame) return;
    logMainCrash(
      "did-fail-load",
      new Error(`code=${code} ${desc} url=${url}`)
    );
  });

  win.webContents.on("render-process-gone", (_event, details) => {
    logMainCrash(
      "render-process-gone",
      new Error(`reason=${details.reason} exitCode=${details.exitCode}`)
    );
    if (details.reason === "clean-exit" || win.isDestroyed()) return;
    // Closing the last window now quits the app, so a crashed page must not look like the
    // app silently vanishing: say what happened and offer to reopen.
    void dialog
      .showMessageBox(win, {
      type: "error",
      buttons: [tr("Rouvrir", "Reopen"), tr("Quitter", "Quit")],
      defaultId: 0,
      cancelId: 1,
      message: tr("Collectif Badgé a rencontré un problème.", "Collectif Badgé ran into a problem."),
      detail: tr(
        "La fenêtre a cessé de répondre. Vous pouvez la rouvrir.",
        "The window stopped working. You can reopen it."
      )
      })
      .then(async ({ response }) => {
        // The page that was driving the print is gone: let the card in progress finish, then
        // stop, so no card is cut off and no job is left behind for the new window.
        if (printing && printing.isPrinting()) await printing.cancelAndWait();
        if (response === 0) {
          try {
            createWindow();
          } catch (err) {
            logMainCrash("createWindow(reopen)", err);
          }
        }
        if (!win.isDestroyed()) win.destroy();
      })
      .catch((err) => logMainCrash("render-process-gone-dialog", err));
  });

  if (isDev) {
    // In dev mode, try the Vite dev server first.
    // If it's not reachable, fall back to the pre-built dist/ so that
    // `npm run start` works even without an active Vite server.
    http.get("http://localhost:5173", (res) => {
      res.resume();
      win.loadURL("http://localhost:5173");
    }).on("error", () => {
      const distIndex = path.join(__dirname, "..", "dist", "index.html");
      if (fssync.existsSync(distIndex)) {
        win.loadFile(distIndex);
      } else {
        win.loadURL("http://localhost:5173");
      }
    });
  } else {
    win.loadFile(path.join(__dirname, "..", "dist", "index.html"));
  }
}

function normalizeVersion(version) {
  return String(version ?? "")
    .trim()
    .replace(/^v/i, "");
}

function compareVersions(a, b) {
  const pa = normalizeVersion(a).split(".").map((x) => Number.parseInt(x, 10) || 0);
  const pb = normalizeVersion(b).split(".").map((x) => Number.parseInt(x, 10) || 0);
  const maxLen = Math.max(pa.length, pb.length);
  for (let i = 0; i < maxLen; i++) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

function fetchJson(url) {
  return new Promise((resolve, reject) => {
    https
      .get(url, (response) => {
        if (!response || response.statusCode == null) {
          reject(new Error("Update request failed."));
          return;
        }
        if (response.statusCode < 200 || response.statusCode >= 300) {
          reject(new Error(`Update metadata HTTP ${response.statusCode}`));
          return;
        }
        let body = "";
        response.setEncoding("utf8");
        response.on("data", (chunk) => {
          body += chunk;
        });
        response.on("end", () => {
          try {
            resolve(JSON.parse(body));
          } catch {
            reject(new Error("Invalid update metadata JSON."));
          }
        });
      })
      .on("error", reject);
  });
}

function cleanUrl(value) {
  const trimmed = String(value ?? "").trim();
  return trimmed || "";
}

function resolveUpdateDownloadUrl(metadata) {
  const releaseUrl = cleanUrl(metadata?.releaseUrl) || UPDATE_FALLBACK_URL;
  if (process.platform === "darwin") {
    const isArm = process.arch === "arm64";
    const arm = cleanUrl(metadata?.desktopDownloadUrlDmgArm64);
    const intel = cleanUrl(metadata?.desktopDownloadUrlDmgX64 || metadata?.desktopDownloadUrlDmgX86);
    return (isArm ? arm : intel) || arm || intel || releaseUrl;
  }
  if (process.platform === "win32") {
    return cleanUrl(metadata?.desktopDownloadUrlExe) || releaseUrl;
  }
  return releaseUrl;
}

async function checkForUpdatesFromRemote() {
  const currentVersion = app.getVersion();
  const metadata = await fetchJson(UPDATE_METADATA_URL);
  const latestVersion = normalizeVersion(metadata?.version || currentVersion);
  const minRequiredVersion = normalizeVersion(metadata?.minRequiredVersion || "");
  const updateAvailable = compareVersions(currentVersion, latestVersion) < 0;
  const forcedByMinRequired = minRequiredVersion
    ? compareVersions(currentVersion, minRequiredVersion) < 0
    : false;
  const mandatory = forcedByMinRequired || (Boolean(metadata?.mandatory) && updateAvailable);
  const releaseUrl = resolveUpdateDownloadUrl(metadata);
  const notes = typeof metadata?.notes === "string" ? metadata.notes : "";
  const result = {
    checkedAt: Date.now(),
    currentVersion,
    latestVersion,
    updateAvailable,
    mandatory,
    minRequiredVersion: minRequiredVersion || null,
    releaseUrl,
    notes,
    error: ""
  };
  updateStatusCache = result;
  return result;
}

ipcMain.handle("updater:getStatus", async () => updateStatusCache);

ipcMain.handle("updater:checkNow", async () => {
  try {
    return await checkForUpdatesFromRemote();
  } catch (error) {
    const message = error instanceof Error ? error.message : "Update check failed.";
    updateStatusCache = {
      ...updateStatusCache,
      checkedAt: Date.now(),
      error: message
    };
    return updateStatusCache;
  }
});

ipcMain.handle("updater:openUpdatePage", async () => {
  const url = updateStatusCache.releaseUrl || UPDATE_FALLBACK_URL;
  await shell.openExternal(url);
  return true;
});

ipcMain.handle("app:quit", () => {
  app.quit();
});

ipcMain.handle("dialog:saveBinaryFile", async (_, payload) => {
  const { defaultFileName, filters, dataBase64, dataBytes, openAfterSave } = payload ?? {};
  const result = await dialog.showSaveDialog({
    title: "Save export",
    defaultPath: defaultFileName,
    filters: Array.isArray(filters) ? filters : []
  });

  if (result.canceled || !result.filePath) {
    return null;
  }

  /** Prefer raw bytes over base64 — large exports (multi .bs) as base64 strings can crash V8 during IPC clone. */
  let buffer;
  if (dataBytes != null) {
    if (Buffer.isBuffer(dataBytes)) {
      buffer = dataBytes;
    } else if (dataBytes instanceof Uint8Array || ArrayBuffer.isView(dataBytes)) {
      const view = dataBytes;
      buffer = Buffer.from(view.buffer, view.byteOffset, view.byteLength);
    } else {
      throw new Error("Invalid dataBytes for saveBinaryFile.");
    }
  } else if (typeof dataBase64 === "string" && dataBase64.length > 0) {
    buffer = Buffer.from(dataBase64, "base64");
  } else {
    throw new Error("Missing file data for saveBinaryFile.");
  }

  await fs.writeFile(result.filePath, buffer);

  if (openAfterSave) {
    await shell.openPath(result.filePath);
  }

  return result.filePath;
});

function handleIpc(channel, listener) {
  try {
    ipcMain.removeHandler(channel);
  } catch {
    /* ignore */
  }
  ipcMain.handle(channel, listener);
}

handleIpc("firebase:getStatus", async () => requireFirebase(firebaseAuth, "auth").getStatus());

handleIpc("firebase:saveJoinConfig", async (_, payload) => {
  const join = requireFirebase(firebaseJoin, "join");
  const auth = requireFirebase(firebaseAuth, "auth");
  const raw = typeof payload === "string" ? payload : payload?.raw ?? payload;
  const parsed =
    typeof raw === "string"
      ? join.parseFirebaseConfigInput(raw)
      : join.normalizePayload(raw || {});
  const saved = await auth.saveConfig(parsed);
  const status = await auth.getStatus();
  return {
    ...status,
    configured: true,
    orgId: saved.orgId,
    projectId: saved.projectId,
    hasJoinSecrets: join.hasJoinSecrets(saved)
  };
});

handleIpc("firebase:clearConfig", async () => {
  const auth = requireFirebase(firebaseAuth, "auth");
  await auth.clearConfig();
  return auth.getStatus();
});

handleIpc("firebase:signIn", async () => {
  const auth = requireFirebase(firebaseAuth, "auth");
  const people = requireFirebase(firebasePeople, "people");
  await auth.signInWithGoogle();
  try {
    await people.ensureMembership();
  } catch (err) {
    // Sign-in succeeded; membership may need a fuller join code — surface that on load.
    logMainCrash("firebaseEnsureMembership", err);
  }
  return auth.getStatus();
});

handleIpc("firebase:signOut", async () => {
  const auth = requireFirebase(firebaseAuth, "auth");
  await auth.clearSession();
  return auth.getStatus();
});

handleIpc("firebase:loadPeople", async () =>
  requireFirebase(firebasePeople, "people").loadPeopleFromFirebase()
);

handleIpc("firebase:fetchProfilePhoto", async (_, payload) =>
  requireFirebase(firebasePeople, "people").fetchProfilePhoto(payload ?? {})
);

try {
  printing = requireElectronModule(path.join("printing", "ipc.cjs")).registerPrintingIpc({
    ipcMain,
    app,
    dialog,
    shell,
    nativeImage,
    getWindow: () => mainWindow
  });
} catch (err) {
  // Never abort startup: without the printing code the app still exports badges.
  logMainCrash("requirePrinting", err);
  const reason = err instanceof Error ? err.message : String(err);
  handleIpc("printer:list", async () => ({ printers: [], usbAvailable: false, usbError: reason }));
}

app.whenReady().then(() => {
  try {
    createWindow();
  } catch (err) {
    logMainCrash("createWindow", err);
    dialog.showErrorBox(
      "Collectif Badgé",
      err instanceof Error ? err.message : String(err)
    );
    app.quit(1);
    return;
  }
  void checkForUpdatesFromRemote().catch(() => {
    /* ignore startup update failures */
  });

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      try {
        createWindow();
      } catch (err) {
        logMainCrash("createWindow(activate)", err);
      }
    }
  });
});

app.on("window-all-closed", () => {
  // Closing the window quits, on macOS too: nothing of the app keeps running in the background.
  // A renderer crash no longer looks like an instant quit, because "render-process-gone"
  // above explains it and offers to reopen before the window goes away.
  app.quit();
});
