import type { NoctuListStatus, PeopleResponse, UpdateStatus } from "./types";

/** Bridge exposed by `electron/preload.cjs`. Absent when the page runs in a plain browser. */
interface ElectronAPI {
  firebaseGetStatus: () => Promise<NoctuListStatus>;
  firebaseSaveJoinConfig: (payload: string) => Promise<NoctuListStatus>;
  firebaseClearConfig: () => Promise<NoctuListStatus>;
  firebaseSignIn: () => Promise<NoctuListStatus>;
  firebaseSignOut: () => Promise<NoctuListStatus>;
  firebaseLoadPeople: () => Promise<PeopleResponse>;
  firebaseFetchProfilePhoto: (payload: {
    profilePhotoUrl?: string;
    profilePhotoPath?: string;
  }) => Promise<{ base64: string; mimeType: string; fromCache?: boolean } | null>;
  updaterGetStatus: () => Promise<UpdateStatus>;
  updaterCheckNow: () => Promise<UpdateStatus>;
  updaterOpenUpdatePage: () => Promise<boolean>;
  appQuit: () => Promise<void>;
  saveBinaryFile: (payload: {
    defaultFileName: string;
    filters: Array<{ name: string; extensions: string[] }>;
    /** Preferred for large exports: avoids a base64 megastring crossing IPC. */
    dataBytes?: Uint8Array;
    dataBase64?: string;
    openAfterSave?: boolean;
  }) => Promise<string | null>;
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}

export {};
