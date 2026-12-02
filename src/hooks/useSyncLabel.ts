import { useTranslation } from "react-i18next";
import { formatRelativeTime, useClock } from "../lib/relativeTime";
import type { SyncInfo } from "./useNoctuList";

/** Sentence describing the synchronisation state, e.g. "Synchronisé · il y a 2 min". */
export function useSyncLabel(sync: SyncInfo): string {
  const { t, i18n } = useTranslation();
  const now = useClock();
  if (sync.state === "syncing") return t("sync.syncing");
  if (sync.state === "error") return t("sync.failed");
  if (sync.lastSyncedAt == null) return t("sync.never");
  const when = formatRelativeTime(sync.lastSyncedAt, now, i18n.language);
  return when ? t("sync.syncedAgo", { when }) : t("sync.syncedJustNow");
}
