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
