import { useCallback, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Dialog } from "../components/Dialog";
import { AutoThemeIcon, InfoIcon, LinkIcon, MoonIcon, PaletteIcon, PrinterIcon, SunIcon } from "../components/Icons";
import { PrintDialog } from "../components/PrintDialog";
import { Segmented, SettingsBlock, SettingsRow, StatusPill, Switch } from "../components/SettingsKit";
import type { NoctuListConnection } from "../hooks/useNoctuList";
import { useSyncLabel } from "../hooks/useSyncLabel";
import type { UpdateChecker } from "../hooks/useUpdateStatus";
import { usePrinterDetails } from "../hooks/usePrinterDetails";
import { usePrinterList } from "../hooks/usePrinterList";
import { DEFAULT_PRINT_SETTINGS, usePrintSettings } from "../lib/printSettings";
import { renderTestCardPng } from "../lib/testCard";
import type { ThemePref } from "../theme";

export type SettingsSection = "connection" | "printer" | "appearance" | "about";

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

type SliderProps = {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format: (value: number) => string;
  onChange: (value: number) => void;
};

function Slider({ label, value, min, max, step, format, onChange }: SliderProps) {
  return (
    <span className="print-slider">
      <input
        type="range"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
      />
      <output>{format(value)}</output>
    </span>
  );
}

const TEST_CARD = [{ id: "test-card" }];

function PrinterSection() {
  const { t } = useTranslation();
  const api = window.electronAPI;
  const [settings, update] = usePrintSettings();
  const { printers, refresh } = usePrinterList(false);
  const [testing, setTesting] = useState(false);
  const [logNote, setLogNote] = useState("");

  const printer = printers?.printers[0] ?? null;
  // Re-read after a test print (dialog closed), so the state shown stays current.
  const details = usePrinterDetails(printer?.id ?? "", String(testing), !testing);
  const info = details.status === "ready" ? details.details : null;
  const layoutChanged =
    settings.activeRows !== DEFAULT_PRINT_SETTINGS.activeRows || settings.rowOffset !== DEFAULT_PRINT_SETTINGS.rowOffset;
  const signed = (value: number) => (value > 0 ? `+${value}` : String(value));
  const colourChanged =
    settings.brightness !== DEFAULT_PRINT_SETTINGS.brightness ||
    settings.contrast !== DEFAULT_PRINT_SETTINGS.contrast ||
    settings.gamma !== DEFAULT_PRINT_SETTINGS.gamma;

  async function saveLog() {
    setLogNote("");
    try {
      const saved = await api?.printerSaveDiagnostics?.();
      setLogNote(saved ? t("print.settings.logSaved", { path: saved }) : t("print.settings.logNone"));
    } catch (e) {
      setLogNote(e instanceof Error ? e.message : String(e));
    }
  }

  const captureTestCard = useCallback(async () => {
    const png = await renderTestCardPng();
    return { front: png, back: png };
  }, []);

  return (
    <>
      <SettingsBlock title={t("print.settings.printerBlock")}>
        <SettingsRow
          title={t("print.settings.status")}
          subtitle={
            printers && !printers.usbAvailable && printers.usbError
              ? printers.usbError === "unsupported"
                ? t("print.dialog.unsupported")
                : printers.usbError
              : t("print.settings.statusHint")
          }
        >
          {printers === null ? (
            <StatusPill tone="neutral">{t("print.dialog.searching")}</StatusPill>
          ) : !printers.usbAvailable ? (
            <StatusPill tone="attention">{t("print.settings.usbDown")}</StatusPill>
          ) : printer ? (
            <StatusPill tone="ok">{`${printer.label} · ${t("print.settings.detected")}`}</StatusPill>
          ) : (
            <StatusPill tone="neutral">{t("print.settings.notDetected")}</StatusPill>
          )}
          <button type="button" className="tonal" disabled={printers === null} onClick={refresh}>
            {t("print.settings.refresh")}
          </button>
        </SettingsRow>
        {info?.serial ? (
          <SettingsRow title={t("print.info.serial")}>
            <span className="settings-value">{info.serial}</span>
          </SettingsRow>
        ) : null}
        {info?.version ? (
          <SettingsRow title={t("print.info.version")}>
            <span className="settings-value">{info.version}</span>
          </SettingsRow>
        ) : null}
        {info && info.status.code !== "unknown" ? (
          <SettingsRow title={t("print.info.state")}>
            <StatusPill tone={info.status.code === "ready" || info.status.code === "busy" ? "ok" : "attention"}>
              {t(`print.state.${info.status.code}`)}
            </StatusPill>
          </SettingsRow>
        ) : null}
        {info?.status.ribbonLow ? (
          <SettingsRow title={t("print.info.ribbonTitle")}>
            <StatusPill tone="attention">{t("print.info.ribbonLowShort")}</StatusPill>
          </SettingsRow>
        ) : null}
      </SettingsBlock>

      <SettingsBlock title={t("print.settings.testBlock")}>
        <SettingsRow title={t("print.settings.testTitle")} subtitle={t("print.settings.testHint")}>
          <button type="button" className="tonal" onClick={() => setTesting(true)}>
            {t("print.settings.testButton")}
          </button>
        </SettingsRow>
      </SettingsBlock>

      <SettingsBlock title={t("print.settings.renderBlock")}>
        <SettingsRow title={t("print.settings.resinTitle")} subtitle={t("print.settings.resinHint")}>
          <Switch
            checked={settings.resinBlack}
            onChange={(resinBlack) => update({ resinBlack })}
            label={t("print.settings.resinTitle")}
          />
        </SettingsRow>
        <SettingsRow title={t("print.settings.brightness")}>
          <Slider
            label={t("print.settings.brightness")}
            value={settings.brightness}
            min={-50}
            max={50}
            step={1}
            format={signed}
            onChange={(brightness) => update({ brightness })}
          />
        </SettingsRow>
        <SettingsRow title={t("print.settings.contrast")}>
          <Slider
            label={t("print.settings.contrast")}
            value={settings.contrast}
            min={-50}
            max={50}
            step={1}
            format={signed}
            onChange={(contrast) => update({ contrast })}
          />
        </SettingsRow>
        <SettingsRow title={t("print.settings.gamma")}>
          <Slider
            label={t("print.settings.gamma")}
            value={settings.gamma}
            min={0.5}
            max={2}
            step={0.05}
            format={(value) => value.toFixed(2)}
            onChange={(gamma) => update({ gamma })}
          />
        </SettingsRow>
        <SettingsRow title={t("print.settings.resetTitle")} subtitle={t("print.settings.resetHint")}>
          <button
            type="button"
            disabled={!colourChanged}
            onClick={() =>
              update({
                brightness: DEFAULT_PRINT_SETTINGS.brightness,
                contrast: DEFAULT_PRINT_SETTINGS.contrast,
                gamma: DEFAULT_PRINT_SETTINGS.gamma
              })
            }
          >
            {t("print.settings.reset")}
          </button>
        </SettingsRow>
        <SettingsRow title={t("print.settings.rotationTitle")} subtitle={t("print.settings.rotationHint")}>
          <Segmented<"cw" | "ccw">
            label={t("print.settings.rotationTitle")}
            value={settings.rotation}
            onChange={(rotation) => update({ rotation })}
            options={[
              { value: "cw", label: t("print.settings.rotationCw") },
              { value: "ccw", label: t("print.settings.rotationCcw") }
            ]}
          />
        </SettingsRow>
      </SettingsBlock>

      <SettingsBlock title={t("print.settings.layoutBlock")}>
        <SettingsRow title={t("print.settings.activeRows")} subtitle={t("print.settings.activeRowsHint")}>
          <Slider
            label={t("print.settings.activeRows")}
            value={settings.activeRows}
            min={520}
            max={648}
            step={1}
            format={(value) => String(value)}
            onChange={(activeRows) => update({ activeRows })}
          />
        </SettingsRow>
        <SettingsRow title={t("print.settings.rowOffset")} subtitle={t("print.settings.rowOffsetHint")}>
          <Slider
            label={t("print.settings.rowOffset")}
            value={settings.rowOffset}
            min={-40}
            max={40}
            step={1}
            format={signed}
            onChange={(rowOffset) => update({ rowOffset })}
          />
        </SettingsRow>
        <SettingsRow title={t("print.settings.layoutReset")} subtitle={t("print.settings.layoutResetHint")}>
          <button
            type="button"
            disabled={!layoutChanged}
            onClick={() =>
              update({ activeRows: DEFAULT_PRINT_SETTINGS.activeRows, rowOffset: DEFAULT_PRINT_SETTINGS.rowOffset })
            }
          >
            {t("print.settings.reset")}
          </button>
        </SettingsRow>
      </SettingsBlock>

      <SettingsBlock title={t("print.settings.duplexBlock")}>
        <SettingsRow title={t("print.settings.flipTitle")} subtitle={t("print.settings.flipHint")}>
          <Segmented<"batch" | "perCard">
            label={t("print.settings.flipTitle")}
            value={settings.flipMode}
            onChange={(flipMode) => update({ flipMode })}
            options={[
              { value: "batch", label: t("print.settings.flipBatch") },
              { value: "perCard", label: t("print.settings.flipPerCard") }
            ]}
          />
        </SettingsRow>
        {settings.flipMode === "batch" ? (
          <SettingsRow title={t("print.settings.orderTitle")} subtitle={t("print.settings.orderHint")}>
            <Segmented<"reversed" | "same">
              label={t("print.settings.orderTitle")}
              value={settings.backOrder}
              onChange={(backOrder) => update({ backOrder })}
              options={[
                { value: "reversed", label: t("print.settings.orderReversed") },
                { value: "same", label: t("print.settings.orderSame") }
              ]}
            />
          </SettingsRow>
        ) : null}
      </SettingsBlock>

      <SettingsBlock title={t("print.settings.diagBlock")}>
        <SettingsRow title={t("print.settings.logTitle")} subtitle={logNote || t("print.settings.logHint")}>
          <button type="button" className="tonal" onClick={() => void saveLog()}>
            {t("print.settings.logButton")}
          </button>
        </SettingsRow>
        <SettingsRow title={t("print.settings.virtualTitle")} subtitle={t("print.settings.virtualHint")}>
          <Switch
            checked={settings.virtualPrinter}
            onChange={(virtualPrinter) => update({ virtualPrinter })}
            label={t("print.settings.virtualTitle")}
          />
        </SettingsRow>
      </SettingsBlock>

      {testing ? (
        <PrintDialog
          title={t("print.settings.testTitle")}
          cards={TEST_CARD}
          captureCard={captureTestCard}
          lockedSides="front"
          onClose={() => setTesting(false)}
        />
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
      id: "printer",
      title: t("print.settings.title"),
      subtitle: t("print.settings.subtitle"),
      icon: <PrinterIcon size={20} />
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
          {current.id === "printer" ? <PrinterSection /> : null}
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
