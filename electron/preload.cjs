const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("electronAPI", {
  firebaseGetStatus: () => ipcRenderer.invoke("firebase:getStatus"),
  firebaseSaveJoinConfig: (payload) => ipcRenderer.invoke("firebase:saveJoinConfig", payload),
  firebaseClearConfig: () => ipcRenderer.invoke("firebase:clearConfig"),
  firebaseSignIn: () => ipcRenderer.invoke("firebase:signIn"),
  firebaseSignOut: () => ipcRenderer.invoke("firebase:signOut"),
  firebaseLoadPeople: () => ipcRenderer.invoke("firebase:loadPeople"),
  firebaseFetchProfilePhoto: (payload) => ipcRenderer.invoke("firebase:fetchProfilePhoto", payload),
  updaterGetStatus: () => ipcRenderer.invoke("updater:getStatus"),
  updaterCheckNow: () => ipcRenderer.invoke("updater:checkNow"),
  updaterOpenUpdatePage: () => ipcRenderer.invoke("updater:openUpdatePage"),
  appQuit: () => ipcRenderer.invoke("app:quit"),
  saveBinaryFile: (payload) => ipcRenderer.invoke("dialog:saveBinaryFile", payload),
  printerList: (opts) => ipcRenderer.invoke("printer:list", opts),
  printerInfo: (printerId) => ipcRenderer.invoke("printer:info", printerId),
  printerCreateJob: (payload) => ipcRenderer.invoke("printer:createJob", payload),
  printerAddFace: (payload) => ipcRenderer.invoke("printer:addFace", payload),
  printerStart: (jobId) => ipcRenderer.invoke("printer:start", jobId),
  printerContinue: (jobId) => ipcRenderer.invoke("printer:continue", jobId),
  printerResume: (jobId, opts) => ipcRenderer.invoke("printer:resume", jobId, opts),
  printerCancel: (jobId) => ipcRenderer.invoke("printer:cancel", jobId),
  printerDiscard: (jobId) => ipcRenderer.invoke("printer:discard", jobId),
  printerOnJobChange: (callback) => {
    const listener = (_event, snapshot) => callback(snapshot);
    ipcRenderer.on("printer:jobChange", listener);
    return () => ipcRenderer.removeListener("printer:jobChange", listener);
  },
  printerSaveDiagnostics: () => ipcRenderer.invoke("printer:saveDiagnostics"),
  printerOpenVirtualOutput: (jobId) => ipcRenderer.invoke("printer:openVirtualOutput", jobId)
});
