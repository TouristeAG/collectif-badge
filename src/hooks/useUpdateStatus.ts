import { useCallback, useEffect, useState } from "react";
import type { UpdateStatus } from "../types";

export interface UpdateChecker {
  /** Result of the last check; null before the first one and outside the desktop app. */
  status: UpdateStatus | null;
  checking: boolean;
  /** Asks the release server again. */
  check: () => Promise<void>;
  /** Opens the download page of the latest version in the browser. */
  openDownload: () => void;
  quit: () => void;
}

/** Version of the app and availability of a newer release, checked once at launch. */
export function useUpdateStatus(): UpdateChecker {
  const api = window.electronAPI;
  const [status, setStatus] = useState<UpdateStatus | null>(null);
  const [checking, setChecking] = useState(false);

  const check = useCallback(async () => {
    if (!api) return;
    setChecking(true);
    try {
      setStatus(await api.updaterCheckNow());
    } catch {
      /* the check is best-effort: keep the last known status */
    } finally {
      setChecking(false);
    }
  }, [api]);

  useEffect(() => {
    void check();
  }, [check]);

  const openDownload = useCallback(() => {
    void api?.updaterOpenUpdatePage();
  }, [api]);

  const quit = useCallback(() => {
    void api?.appQuit();
  }, [api]);

  return { status, checking, check, openDownload, quit };
}
