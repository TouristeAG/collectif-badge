import { useTranslation } from "react-i18next";
import type { UpdateChecker } from "../hooks/useUpdateStatus";
import { Dialog } from "./Dialog";
import { CloseIcon, DownloadIcon } from "./Icons";

type BannerProps = {
  updates: UpdateChecker;
  onDismiss: () => void;
};

/** Dismissible line above the page announcing an optional update. */
export function UpdateBanner({ updates, onDismiss }: BannerProps) {
  const { t } = useTranslation();
  const status = updates.status;
  if (!status?.updateAvailable || status.mandatory) return null;
  return (
    <div className="update-banner" role="status">
      <span className="update-banner-icon" aria-hidden="true">
        <DownloadIcon size={18} />
      </span>
      <div className="update-banner-text">
        <strong>{t("update.availableTitle", { version: status.latestVersion ?? "?" })}</strong>
        {status.notes ? <span>{status.notes}</span> : null}
      </div>
      <button type="button" className="primary" onClick={updates.openDownload}>
        {t("update.download")}
      </button>
      <button type="button" className="icon-button" onClick={onDismiss} aria-label={t("update.later")} title={t("update.later")}>
        <CloseIcon size={16} />
      </button>
    </div>
  );
}

/** Blocking dialog for an update the app cannot run without. */
export function MandatoryUpdateDialog({ updates }: { updates: UpdateChecker }) {
  const { t } = useTranslation();
  const status = updates.status;
  if (!status?.updateAvailable || !status.mandatory) return null;
  return (
    <Dialog
      title={t("update.mandatoryTitle")}
      actions={
        <>
          <button type="button" onClick={updates.quit}>
            {t("update.quit")}
          </button>
          <button type="button" className="primary" onClick={updates.openDownload}>
            {t("update.download")}
          </button>
        </>
      }
    >
      <p>
        {t("update.mandatoryBody", {
          current: status.currentVersion,
          latest: status.latestVersion ?? "?"
        })}
      </p>
      {status.notes ? <p className="hint">{status.notes}</p> : null}
    </Dialog>
  );
}
