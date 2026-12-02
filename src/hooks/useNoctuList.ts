import { useCallback, useEffect, useRef, useState } from "react";
import { errorMessage } from "../lib/errors";
import { normalizePeople } from "../lib/people";
import type { NoctuListStatus, PersonRecord } from "../types";
import { clearPhotoCache } from "./useProfilePhoto";

export type SyncState = "idle" | "syncing" | "ok" | "error";

export interface SyncInfo {
  state: SyncState;
  /** When people were last loaded successfully, in epoch milliseconds. */
  lastSyncedAt: number | null;
  /** Technical detail of the last failure; empty unless `state` is "error". */
  error: string;
}

export interface NoctuListConnection {
  /** False when the page runs outside the desktop app: NoctuList cannot be reached at all. */
  available: boolean;
  /** True once the stored connection state has been read. */
  ready: boolean;
  status: NoctuListStatus | null;
  /** A connection action (save code, sign in, sign out) is in progress. */
  busy: boolean;
  people: PersonRecord[];
  sync: SyncInfo;
  /** Stores an organisation join code. Rejects with a readable message when the code is refused. */
  saveJoinCode: (raw: string) => Promise<void>;
  /** Opens Google sign-in in the browser. Rejects when sign-in fails or times out. */
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
  /** Signs out and forgets the organisation. */
  clearOrganisation: () => Promise<void>;
  /** Reloads people from NoctuList. Never rejects: failures land in `sync`. */
  refresh: () => Promise<void>;
}

const IDLE_SYNC: SyncInfo = { state: "idle", lastSyncedAt: null, error: "" };

/** Connection to the NoctuList organisation and the people loaded from it. */
export function useNoctuList(): NoctuListConnection {
  const api = window.electronAPI;
  const [ready, setReady] = useState(!api);
  const [status, setStatus] = useState<NoctuListStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [people, setPeople] = useState<PersonRecord[]>([]);
  const [sync, setSync] = useState<SyncInfo>(IDLE_SYNC);
  const syncingRef = useRef(false);

  const forgetPeople = useCallback(() => {
    setPeople([]);
    setSync(IDLE_SYNC);
    clearPhotoCache();
  }, []);

  const refresh = useCallback(async () => {
    if (!api || syncingRef.current) return;
    syncingRef.current = true;
    setSync((previous) => ({ ...previous, state: "syncing", error: "" }));
    try {
      const response = await api.firebaseLoadPeople();
      setPeople(normalizePeople(response));
      setSync({ state: "ok", lastSyncedAt: Date.now(), error: "" });
    } catch (error) {
      // Keep the people already on screen; the pill reports the failure and offers a retry.
      setSync((previous) => ({ ...previous, state: "error", error: errorMessage(error) }));
    } finally {
      syncingRef.current = false;
    }
    // A failed load may mean the session expired: re-read it so the app can ask to sign in again.
    try {
      setStatus(await api.firebaseGetStatus());
    } catch {
      /* keep the last known status */
    }
  }, [api]);

  useEffect(() => {
    if (!api) return;
    let cancelled = false;
    api
      .firebaseGetStatus()
      .then((next) => {
        if (!cancelled) setStatus(next);
      })
      .catch(() => {
        if (!cancelled) setStatus(null);
      })
      .finally(() => {
        if (!cancelled) setReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, [api]);

  // Load people as soon as an account is connected: at launch and right after sign-in.
  const signedIn = Boolean(status?.signedIn);
  useEffect(() => {
    if (signedIn) void refresh();
  }, [signedIn, refresh]);

  const runAction = useCallback(async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      throw new Error(errorMessage(error), { cause: error });
    } finally {
      setBusy(false);
    }
  }, []);

  const saveJoinCode = useCallback(
    (raw: string) =>
      runAction(async () => {
        if (!api) return;
        await api.firebaseSaveJoinConfig(raw.trim());
        setStatus(await api.firebaseGetStatus());
      }),
    [api, runAction]
  );

  const signIn = useCallback(
    () =>
      runAction(async () => {
        if (!api) return;
        setStatus(await api.firebaseSignIn());
      }),
    [api, runAction]
  );

  const signOut = useCallback(
    () =>
      runAction(async () => {
        if (!api) return;
        setStatus(await api.firebaseSignOut());
        forgetPeople();
      }),
    [api, runAction, forgetPeople]
  );

  const clearOrganisation = useCallback(
    () =>
      runAction(async () => {
        if (!api) return;
        setStatus(await api.firebaseClearConfig());
        forgetPeople();
      }),
    [api, runAction, forgetPeople]
  );

  return {
    available: Boolean(api),
    ready,
    status,
    busy,
    people,
    sync,
    saveJoinCode,
    signIn,
    signOut,
    clearOrganisation,
    refresh
  };
}
