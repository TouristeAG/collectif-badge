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
  saveBinaryFile: (payload) => ipcRenderer.invoke("dialog:saveBinaryFile", payload)
});
