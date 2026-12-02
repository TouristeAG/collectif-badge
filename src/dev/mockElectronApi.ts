/*
 * Development only. Simulates the desktop bridge so the interface can run in a plain browser:
 *   http://localhost:5173/?mock            connected, people loaded
 *   http://localhost:5173/?mock=welcome    no organisation yet
 *   http://localhost:5173/?mock=signin     organisation stored, not signed in
 *   http://localhost:5173/?mock=error      connected, loading people fails
 *   http://localhost:5173/?mock=update     connected, an optional update is available
 *   http://localhost:5173/?mock=mandatory  connected, a mandatory update blocks the app
 * Never bundled in production: main.tsx imports it behind `import.meta.env.DEV`.
 */
import type { NoctuListStatus, PeopleResponse, PersonRecord, UpdateStatus } from "../types";

const FIRST_NAMES = [
  "Alice", "Bastien", "Chloé", "David", "Élodie", "Farid", "Gaëlle", "Hugo", "Inès", "Jonas",
  "Katia", "Léo", "Maëlle", "Nils", "Océane", "Pablo", "Quentin", "Rania", "Samuel", "Théa",
  "Ugo", "Valentine", "William", "Yasmine", "Zoé"
];
const LAST_NAMES = [
  "Morel", "Rey", "Favre", "Lanz", "Bonvin", "Haddad", "Perret", "Schmid", "Roux", "Keller",
  "Monnier", "Berset", "Clerc", "Dubois", "Rochat"
];
const RANKS = ["Bar", "Accueil", "Technique", "Vestiaire", "Sécurité", "Cuisine"];
const VENUES = ["Le Groove", "Le Terreau"];

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function buildPeople(): PersonRecord[] {
  const people: PersonRecord[] = [];
  for (let i = 0; i < 46; i++) {
    const first = FIRST_NAMES[i % FIRST_NAMES.length];
    const last = LAST_NAMES[(i * 7) % LAST_NAMES.length];
    const slug = `${first}.${last}`.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
    if (i % 5 === 3) {
      people.push({
        id: `firebase_guests:${i}`,
        source: "firebase_guests",
        rowNumber: i,
        category: "permanent_guest",
        displayName: `${first} ${last}`,
        abbreviation: last,
        eventManagerId: `G${1000 + i}`,
        email: i % 2 ? `${slug}@exemple.ch` : "",
        invitations: (i % 3) + 1,
        venue: VENUES[i % VENUES.length],
        profilePhotoPath: i % 2 ? `orgs/demo/profilePhotos/guests/G${1000 + i}.jpg` : undefined
      });
    } else if (i % 11 === 10) {
      people.push({
        id: `firebase_temp_guests:${i}`,
        source: "firebase_temp_guests",
        rowNumber: i,
        category: "temporary_guest",
        displayName: `${first} ${last}`,
        eventManagerId: `T${1000 + i}`,
        invitations: 1,
        venue: VENUES[i % VENUES.length],
        eventDate: "2026-12-12",
        artistName: "DJ Lune",
        artistContactPhone: "+41 79 000 00 00",
        notes: "Liste de l’artiste"
      });
    } else {
      people.push({
        id: `firebase_volunteers:${i}`,
        source: "firebase_volunteers",
        rowNumber: i,
        category: "volunteer",
        displayName: `${first} ${last}`,
        abbreviation: last,
        eventManagerId: `V${1000 + i}`,
        email: `${slug}@exemple.ch`,
        phone: i % 3 === 0 ? `+41 78 ${100 + i} 20 ${10 + i}` : "",
        rank: RANKS[i % RANKS.length],
        active: i % 9 !== 8,
        nfcCardUid: i % 4 === 0 ? `04:A2:${(16 + i).toString(16).toUpperCase()}:9F` : undefined,
        profilePhotoPath: i % 3 !== 1 ? `orgs/demo/profilePhotos/volunteers/V${1000 + i}.jpg` : undefined
      });
    }
  }
  return people.sort((a, b) => a.displayName.localeCompare(b.displayName, "fr", { sensitivity: "base" }));
}

/** A flat-colour portrait placeholder, encoded as JPEG like a stored profile photo. */
function fakePhoto(seed: string): { base64: string; mimeType: string } | null {
  let hash = 0;
  for (const char of seed) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  const hue = hash % 360;
  const canvas = document.createElement("canvas");
  canvas.width = 480;
  canvas.height = 480;
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.fillStyle = `hsl(${hue} 45% 62%)`;
  context.fillRect(0, 0, 480, 480);
  context.fillStyle = `hsl(${hue} 40% 86%)`;
  context.beginPath();
  context.arc(240, 192, 92, 0, Math.PI * 2);
  context.fill();
  context.beginPath();
  context.ellipse(240, 500, 180, 190, 0, 0, Math.PI * 2);
  context.fill();
  return { base64: canvas.toDataURL("image/jpeg", 0.85).split(",")[1], mimeType: "image/jpeg" };
}

export function installMockElectronApi(): void {
  const scenario = new URLSearchParams(window.location.search).get("mock") || "connected";
  const people = buildPeople();

  const status: NoctuListStatus = {
    configured: scenario !== "welcome",
    signedIn: scenario !== "welcome" && scenario !== "signin",
    email: scenario !== "welcome" && scenario !== "signin" ? "admin@collectif-nocturne.ch" : "",
    orgId: scenario !== "welcome" ? "collectif-nocturne" : "",
    projectId: scenario !== "welcome" ? "noctulist-demo" : "",
    hasJoinSecrets: scenario !== "welcome",
    memberReady: true
  };

  const update: UpdateStatus = {
    checkedAt: Date.now(),
    currentVersion: "2.0.0",
    latestVersion: scenario === "update" || scenario === "mandatory" ? "2.1.0" : "2.0.0",
    updateAvailable: scenario === "update" || scenario === "mandatory",
    mandatory: scenario === "mandatory",
    minRequiredVersion: null,
    releaseUrl: "https://example.com",
    notes: scenario === "update" || scenario === "mandatory" ? "Corrections et améliorations." : "",
    error: ""
  };

  window.electronAPI = {
    firebaseGetStatus: async () => ({ ...status }),
    firebaseSaveJoinConfig: async (payload) => {
      await wait(400);
      if (!payload.startsWith("noctulist-fb:")) {
        throw new Error(
          "Error invoking remote method 'firebase:saveJoinConfig': Error: Not a NoctuList join code (expected noctulist-fb:…)."
        );
      }
      Object.assign(status, {
        configured: true,
        orgId: "collectif-nocturne",
        projectId: "noctulist-demo",
        hasJoinSecrets: true
      });
      return { ...status };
    },
    firebaseClearConfig: async () => {
      Object.assign(status, { configured: false, signedIn: false, email: "", orgId: "", projectId: "" });
      return { ...status };
    },
    firebaseSignIn: async () => {
      await wait(1200);
      Object.assign(status, { signedIn: true, email: "admin@collectif-nocturne.ch" });
      return { ...status };
    },
    firebaseSignOut: async () => {
      Object.assign(status, { signedIn: false, email: "" });
      return { ...status };
    },
    firebaseLoadPeople: async (): Promise<PeopleResponse> => {
      await wait(700);
      if (scenario === "error") {
        throw new Error("Error invoking remote method 'firebase:loadPeople': Error: fetch failed");
      }
      return {
        people,
        counts: {
          total: people.length,
          volunteers: people.filter((p) => p.category === "volunteer").length,
          permanentGuests: people.filter((p) => p.category === "permanent_guest").length,
          volunteerGuests: 0,
          temporaryGuests: people.filter((p) => p.category === "temporary_guest").length
        }
      };
    },
    firebaseFetchProfilePhoto: async (payload) => {
      await wait(150);
      const ref = payload.profilePhotoPath || payload.profilePhotoUrl;
      return ref ? fakePhoto(ref) : null;
    },
    updaterGetStatus: async () => ({ ...update }),
    updaterCheckNow: async () => {
      await wait(500);
      return { ...update, checkedAt: Date.now() };
    },
    updaterOpenUpdatePage: async () => true,
    appQuit: async () => {},
    saveBinaryFile: async () => null
  };
}
