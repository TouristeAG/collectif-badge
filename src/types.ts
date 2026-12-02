export type PersonCategory =
  | "volunteer"
  | "permanent_guest"
  | "volunteer_guest"
  | "temporary_guest";

/** One volunteer or guest, as read from the NoctuList organisation. */
export interface PersonRecord {
  id: string;
  /** NoctuList identifier (NanoID): encoded in the QR code on the back of the badge. */
  eventManagerId?: string;
  source: string;
  rowNumber: number;
  category: PersonCategory;
  displayName: string;
  /** Last name, or its abbreviation, as stored in NoctuList. */
  abbreviation?: string;
  email?: string;
  phone?: string;
  nfcCardUid?: string;
  rank?: string;
  active?: boolean;
  invitations?: number;
  venue?: string;
  eventDate?: string;
  artistName?: string;
  artistContactPhone?: string;
  notes?: string;
  /** Storage download URL of the NoctuList profile photo; the cleared sentinel is "-". */
  profilePhotoUrl?: string;
  /** Storage object path of the profile photo under the organisation. */
  profilePhotoPath?: string;
}

/** Connection state reported by the desktop process. */
export interface NoctuListStatus {
  /** An organisation join code is stored. */
  configured: boolean;
  signedIn: boolean;
  email: string;
  orgId: string;
  projectId: string;
  hasJoinSecrets: boolean;
  memberReady: boolean;
}

export interface PeopleResponse {
  people: PersonRecord[];
  counts: {
    total: number;
    volunteers: number;
    permanentGuests: number;
    volunteerGuests: number;
    temporaryGuests: number;
  };
}

export interface UpdateStatus {
  checkedAt: number | null;
  currentVersion: string;
  latestVersion: string | null;
  updateAvailable: boolean;
  mandatory: boolean;
  minRequiredVersion: string | null;
  releaseUrl: string;
  notes: string;
  error: string;
}

/** A printer the desktop process can reach: a USB card printer, or the virtual one used for rehearsal. */
export interface PrinterInfo {
  id: string;
  kind: "usb" | "virtual";
  label: string;
  vendorId?: number;
  productId?: number;
  serial?: string;
}

/** What the printer says about itself, from its own status. `unknown`: it sent no status. */
export type PrinterStateCode =
  | "ready"
  | "busy"
  | "feederEmpty"
  | "coverOpen"
  | "noRibbon"
  | "ribbonEnded"
  | "error"
  | "unknown";

/** Who the printer is (from USB) and how it is (from its own status). */
export interface PrinterDetails {
  model: string;
  serial: string | null;
  /** Device release number from the USB descriptor. */
  version: string | null;
  /** `ribbonLow`: the printer itself says the ribbon is nearly finished. */
  status: { code: PrinterStateCode; ribbonLow: boolean };
}

export interface PrinterListResult {
  printers: PrinterInfo[];
  /** False when the USB layer could not be loaded; `usbError` then says why. */
  usbAvailable: boolean;
  usbError: string | null;
}

export type PrintSide = "front" | "back";
export type PrintSides = "both" | PrintSide;
export type PrintFlipMode = "batch" | "perCard";
export type PrintBackOrder = "reversed" | "same";

/** How a card image is turned into printer data. Mirrors `electron/printing/encoder.cjs`. */
export interface EncodeOptions {
  rotation: "cw" | "ccw";
  resinBlack: boolean;
  brightness: number;
  contrast: number;
  gamma: number;
}

export type PrintStep =
  | { type: "print"; cardId: string; side: PrintSide; status: PrintStepStatus }
  | { type: "flip"; status: PrintStepStatus };
export type PrintStepStatus = "todo" | "printing" | "done" | "failed";

/** `ribbonType`: the printer reports a ribbon other than YMCKO; nothing was printed yet. */
export type PrintErrorCode =
  | "cover"
  | "feeder"
  | "ribbon"
  | "ribbonType"
  | "card"
  | "io"
  /** The printer went silent after an interruption: it must be switched off and on before resuming. */
  | "needsRestart"
  | "image"
  | "unknown";

/** State of a print job, pushed by the desktop process at every change. */
export interface PrintJobSnapshot {
  id: string;
  state: "idle" | "printing" | "awaitingFlip" | "error" | "cancelled" | "done";
  steps: PrintStep[];
  /** Index in `steps` of the step in progress (or waited on). */
  current: number;
  /** `fromStatus`: the printer's own status stopped the card before anything was sent. */
  /** `afterPrint`: the printer reported the failure once the card had been sent. */
  error: null | { code: PrintErrorCode; raw: string; fromStatus?: boolean; afterPrint?: boolean };
  printerInfo: null | { model: string | null; firmware: string | null; ribbon: string | null; cardsLeft: string | null };
  /** The printer answers no question; the app cannot know exactly when a card is out. */
  mute: boolean;
  /** 0..1 within the card side being printed. */
  stepProgress: number;
  printerId: string;
  /** Cards were written as images by the virtual printer and can be opened. */
  virtualOutput: boolean;
}

export interface PrintJobRequest {
  printerId: string;
  cards: Array<{ id: string }>;
  sides: PrintSides;
  flipMode: PrintFlipMode;
  backOrder: PrintBackOrder;
  encodeOptions: EncodeOptions;
  layout: PrintLayout;
}

/** Where the image lands on the 648-dot print line. Mirrors DEFAULT_LAYOUT in `electron/printing/ipc.cjs`. */
export interface PrintLayout {
  /** Dots of the line that fall on the card (562 on a Badgy200, whose head is 260 dpi). */
  activeRows: number;
  /** Shift of those dots, in dots; positive moves the image towards the bottom of the card. */
  rowOffset: number;
}
