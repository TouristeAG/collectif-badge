import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Dialog } from "../components/Dialog";
import { AutoThemeIcon, InfoIcon, LinkIcon, MoonIcon, PaletteIcon, SunIcon } from "../components/Icons";
import { Segmented, SettingsBlock, SettingsRow, StatusPill, Switch } from "../components/SettingsKit";
import type { NoctuListConnection } from "../hooks/useNoctuList";
import { useSyncLabel } from "../hooks/useSyncLabel";
import type { UpdateChecker } from "../hooks/useUpdateStatus";
import type { ThemePref } from "../theme";

export type SettingsSection = "connection" | "appearance" | "about";

type Props = {
  section: SettingsSection;
  onSectionChange: (section: SettingsSection) => void;
  connection: NoctuListConnection;
  themePref: ThemePref;
  onThemePrefChange: (pref: ThemePref) => void;
  topoEnabled: boolean;
  onTopoEnabledChange: (enabled: boolean) => void;
  updates: UpdateChecker;
};

function ConnectionSection({ connection }: { connection: NoctuListConnection }) {
  const { t } = useTranslation();
  const { status, busy, sync, people } = connection;
  const syncLabel = useSyncLabel(sync);
  const [confirmingLeave, setConfirmingLeave] = useState(false);
  const [error, setError] = useState("");

  async function run(action: () => Promise<void>) {
    setError("");
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <>
      <SettingsBlock title={t("connection.organisationBlock")}>
        <SettingsRow title={t("connection.organisation")}>
          <span className="settings-value">{status?.orgId || "—"}</span>
        </SettingsRow>
        <SettingsRow title={t("connection.account")}>
          <span className="settings-value">{status?.email || "—"}</span>
        </SettingsRow>
        <SettingsRow title={t("connection.state")}>
          <StatusPill tone={status?.signedIn ? "ok" : "attention"}>
            {status?.signedIn ? t("connection.connected") : t("connection.signedOut")}
          </StatusPill>
        </SettingsRow>
      </SettingsBlock>

      <SettingsBlock title={t("connection.syncBlock")}>
        <SettingsRow
          title={syncLabel}
          subtitle={
            sync.state === "error" && sync.error
              ? sync.error
              : t("connection.peopleLoaded", { count: people.length })
          }
        >
          <button type="button" className="tonal" disabled={sync.state === "syncing"} onClick={() => void connection.refresh()}>
            {t("sync.syncNow")}
          </button>
        </SettingsRow>
      </SettingsBlock>

      <SettingsBlock title={t("connection.sessionBlock")}>
        <SettingsRow title={t("connection.signOut")} subtitle={t("connection.signOutHint")}>
          <button type="button" disabled={busy} onClick={() => void run(connection.signOut)}>
            {t("connection.signOut")}
          </button>
        </SettingsRow>
        <SettingsRow title={t("connection.leave")} subtitle={t("connection.leaveHint")}>
          <button type="button" className="danger" disabled={busy} onClick={() => setConfirmingLeave(true)}>
            {t("connection.leave")}
          </button>
        </SettingsRow>
      </SettingsBlock>

      {error ? (
        <p className="notice-error" role="alert">
          {error}
        </p>
      ) : null}

      {confirmingLeave ? (
        <Dialog
          title={t("connection.leaveConfirmTitle")}
          onDismiss={() => setConfirmingLeave(false)}
          actions={
            <>
              <button type="button" onClick={() => setConfirmingLeave(false)}>
                {t("common.cancel")}
              </button>
              <button
                type="button"
                className="primary"
                onClick={() => {
                  setConfirmingLeave(false);
                  void run(connection.clearOrganisation);
                }}
              >
                {t("connection.leave")}
              </button>
            </>
          }
        >
          <p>{t("connection.leaveConfirmBody")}</p>
        </Dialog>
      ) : null}
    </>
  );
}

type AppearanceProps = Pick<
  Props,
  "themePref" | "onThemePrefChange" | "topoEnabled" | "onTopoEnabledChange"
>;

function AppearanceSection({ themePref, onThemePrefChange, topoEnabled, onTopoEnabledChange }: AppearanceProps) {
  const { t, i18n } = useTranslation();
  const language = i18n.language === "en" ? "en" : "fr";
  return (
    <>
      <SettingsBlock title={t("settings.themeBlock")}>
        <SettingsRow title={t("settings.themeTitle")} subtitle={t("settings.themeHint")}>
          <Segmented<ThemePref>
            label={t("settings.themeTitle")}
            value={themePref}
            onChange={onThemePrefChange}
            options={[
              { value: "auto", label: t("settings.themeAuto"), icon: <AutoThemeIcon size={16} /> },
              { value: "light", label: t("settings.themeLight"), icon: <SunIcon size={16} /> },
              { value: "dark", label: t("settings.themeDark"), icon: <MoonIcon size={16} /> }
            ]}
          />
        </SettingsRow>
        <SettingsRow title={t("settings.backgroundTitle")} subtitle={t("settings.backgroundHint")}>
          <Switch checked={topoEnabled} onChange={onTopoEnabledChange} label={t("settings.backgroundTitle")} />
        </SettingsRow>
      </SettingsBlock>

      <SettingsBlock title={t("settings.languageBlock")}>
        <SettingsRow title={t("settings.languageTitle")}>
          <Segmented<"fr" | "en">
            label={t("settings.languageTitle")}
            value={language}
            onChange={(next) => void i18n.changeLanguage(next)}
            options={[
              { value: "fr", label: "Français" },
              { value: "en", label: "English" }
            ]}
          />
        </SettingsRow>
      </SettingsBlock>
    </>
  );
}

function AboutSection({ updates }: { updates: UpdateChecker }) {
  const { t } = useTranslation();
  const { status, checking } = updates;

  let updateLine: string;
  if (checking) updateLine = t("update.checking");
  else if (!status) updateLine = t("update.unavailable");
  else if (status.error) updateLine = t("update.checkFailed");
  else if (status.updateAvailable) updateLine = t("update.found", { version: status.latestVersion ?? "?" });
  else updateLine = t("update.upToDate");

  return (
    <>
      <SettingsBlock title={t("settings.aboutBlock")}>
        <SettingsRow title={t("meta.title")} subtitle={t("settings.aboutBody")}>
          <span className="settings-value">
            {status?.currentVersion ? t("settings.version", { version: status.currentVersion }) : "—"}
          </span>
        </SettingsRow>
      </SettingsBlock>

      <SettingsBlock title={t("update.block")}>
        <SettingsRow title={updateLine} subtitle={status?.updateAvailable && status.notes ? status.notes : undefined}>
          {status?.updateAvailable ? (
            <button type="button" className="primary" onClick={updates.openDownload}>
              {t("update.download")}
            </button>
          ) : (
            <button type="button" className="tonal" disabled={checking || !status} onClick={() => void updates.check()}>
              {t("update.check")}
            </button>
          )}
        </SettingsRow>
      </SettingsBlock>
    </>
  );
}

/** Settings, laid out like NoctuList's desktop settings: categories on the left, blocks on the right. */
export function SettingsPage({
  section,
  onSectionChange,
  connection,
  themePref,
  onThemePrefChange,
  topoEnabled,
  onTopoEnabledChange,
  updates
}: Props) {
  const { t } = useTranslation();
  const sections: Array<{ id: SettingsSection; title: string; subtitle: string; icon: ReactNode }> = [
    {
      id: "connection",
      title: t("connection.title"),
      subtitle: t("connection.subtitle"),
      icon: <LinkIcon size={20} />
    },
    {
      id: "appearance",
      title: t("settings.appearance"),
      subtitle: t("settings.appearanceSubtitle"),
      icon: <PaletteIcon size={20} />
    },
    {
      id: "about",
      title: t("settings.about"),
      subtitle: t("settings.aboutSubtitle"),
      icon: <InfoIcon size={20} />
    }
  ];
  const current = sections.find((item) => item.id === section) ?? sections[0];

  return (
    <div className="settings">
      <nav className="settings-nav panel" aria-label={t("nav.settings")}>
        {sections.map((item) => (
          <button
            key={item.id}
            type="button"
            className="settings-nav-item"
            aria-current={item.id === current.id ? "page" : undefined}
            onClick={() => onSectionChange(item.id)}
          >
            {item.icon}
            <span>{item.title}</span>
          </button>
        ))}
      </nav>

      <div className="settings-detail panel">
        <header className="settings-detail-head">
          <span className="settings-detail-icon" aria-hidden="true">
            {current.icon}
          </span>
          <div>
            <h2>{current.title}</h2>
            <p>{current.subtitle}</p>
          </div>
        </header>

        <div className="settings-blocks">
          {current.id === "connection" ? <ConnectionSection connection={connection} /> : null}
          {current.id === "appearance" ? (
            <AppearanceSection
              themePref={themePref}
              onThemePrefChange={onThemePrefChange}
              topoEnabled={topoEnabled}
              onTopoEnabledChange={onTopoEnabledChange}
            />
          ) : null}
          {current.id === "about" ? <AboutSection updates={updates} /> : null}
        </div>
      </div>
    </div>
  );
}
