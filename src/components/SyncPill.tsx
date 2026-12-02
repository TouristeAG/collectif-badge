import { useTranslation } from "react-i18next";
import type { SyncInfo } from "../hooks/useNoctuList";
import { useSyncLabel } from "../hooks/useSyncLabel";
import { AlertIcon, RefreshIcon } from "./Icons";

type Props = {
  sync: SyncInfo;
  onSync: () => void;
};

/** Synchronisation state in the top bar. A click reloads people from NoctuList. */
export function SyncPill({ sync, onSync }: Props) {
  const { t } = useTranslation();
  const label = useSyncLabel(sync);
  const title =
    sync.state === "error" && sync.error
      ? `${t("sync.retry")} — ${sync.error}`
      : sync.state === "error"
        ? t("sync.retry")
        : t("sync.syncNow");

  return (
    <button
      type="button"
      className="sync-pill"
      data-state={sync.state}
      onClick={onSync}
      disabled={sync.state === "syncing"}
      title={title}
    >
      {sync.state === "syncing" ? (
        <span className="spinner spinner--small" aria-hidden="true" />
      ) : sync.state === "error" ? (
        <AlertIcon size={16} />
      ) : (
        <RefreshIcon size={16} />
      )}
      <span aria-live="polite">{label}</span>
    </button>
  );
}
