import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { PersonRecord } from "../types";
import { BadgeIllustrator } from "./BadgeIllustrator";

type Props = {
  /** People to make badges for, in list order. Never empty. */
  people: [PersonRecord, ...PersonRecord[]];
  onClose: () => void;
};

/** Large dialog hosting the badge editor. Its styles live in `styles/illustrator.css`. */
export function IllustratorDialog({ people, onClose }: Props) {
  const { t } = useTranslation();
  // The editor renders its export menu into this header slot through a portal.
  const [exportSlot, setExportSlot] = useState<HTMLDivElement | null>(null);

  const title =
    people.length > 1
      ? t("illustrator.windowTitleMulti", { count: people.length })
      : people[0].displayName;

  return (
    <div className="illustrator-modal-backdrop" onClick={onClose} role="presentation">
      <section
        className="illustrator-modal-window"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="illustrator-modal-header">
          <div>
            <h2>{title}</h2>
            <p>{t("illustrator.windowSubtitle")}</p>
          </div>
          <div className="illustrator-modal-header-actions">
            <div ref={setExportSlot} className="illustrator-modal-export-slot" />
            <button type="button" className="modal-close-btn" onClick={onClose}>
              {t("common.close")}
            </button>
          </div>
        </header>
        <BadgeIllustrator
          key={people.map((person) => person.id).join("|")}
          people={people}
          exportPortalHost={exportSlot}
        />
      </section>
    </div>
  );
}
