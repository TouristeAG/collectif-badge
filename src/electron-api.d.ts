import type {
  NoctuListStatus,
  PeopleResponse,
  PrinterDetails,
  PrinterListResult,
  PrintJobRequest,
  PrintJobSnapshot,
  PrintSide,
  UpdateStatus
} from "./types";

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
  /** Printing. Absent in builds older than direct printing. */
  printerList?: (opts: { includeVirtual: boolean }) => Promise<PrinterListResult>;
  /** Who the printer is and what state it reports. Null while cards are printing. */
  printerInfo?: (printerId: string) => Promise<PrinterDetails | null>;
  printerCreateJob?: (payload: PrintJobRequest) => Promise<{ jobId: string }>;
  /** `pngBytes`: one card side as PNG, card-shaped; the desktop process resizes it. */
  printerAddFace?: (payload: { jobId: string; cardId: string; side: PrintSide; pngBytes: Uint8Array }) => Promise<void>;
  printerStart?: (jobId: string) => Promise<PrintJobSnapshot>;
  printerContinue?: (jobId: string) => Promise<PrintJobSnapshot>;
  /**
   * `acceptRibbon`: print although the printer reports a ribbon other than YMCKO.
   * `ignoreStatus`: print although the printer's status says it is not ready.
   */
  printerResume?: (jobId: string, opts?: { acceptRibbon?: boolean; ignoreStatus?: boolean }) => Promise<PrintJobSnapshot>;
  printerCancel?: (jobId: string) => Promise<PrintJobSnapshot>;
  printerDiscard?: (jobId: string) => Promise<PrintJobSnapshot | null>;
  /** Returns the function that unsubscribes. */
  printerOnJobChange?: (callback: (snapshot: PrintJobSnapshot) => void) => () => void;
  printerSaveDiagnostics?: () => Promise<string | null>;
  printerOpenVirtualOutput?: (jobId: string) => Promise<void>;
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}

export {};
