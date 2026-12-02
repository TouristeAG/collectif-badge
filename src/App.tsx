import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { AppShell, type Page } from "./components/AppShell";
import { IllustratorDialog } from "./components/IllustratorDialog";
import { SyncPill } from "./components/SyncPill";
import { MandatoryUpdateDialog, UpdateBanner } from "./components/UpdateNotice";
import { useNoctuList } from "./hooks/useNoctuList";
import { usePersistentFlag } from "./hooks/usePersistentFlag";
import { useUpdateStatus } from "./hooks/useUpdateStatus";
import { CloakroomPage } from "./pages/CloakroomPage";
import { PeoplePage } from "./pages/PeoplePage";
import { SettingsPage, type SettingsSection } from "./pages/SettingsPage";
import { WelcomePage } from "./pages/WelcomePage";
import { useThemePref } from "./theme";
import type { PersonRecord } from "./types";

function App() {
  const { t } = useTranslation();
  const connection = useNoctuList();
  const updates = useUpdateStatus();
  const [themePref, setThemePref] = useThemePref();
  const [topoEnabled, setTopoEnabled] = usePersistentFlag("cb-topo", true);
  const [railCollapsed, setRailCollapsed] = usePersistentFlag("cb-rail-collapsed", false);
  const [page, setPage] = useState<Page>("people");
  const [settingsSection, setSettingsSection] = useState<SettingsSection>("connection");
  const [updateDismissed, setUpdateDismissed] = useState(false);
  /** People whose badges are open in the editor; null when the editor is closed. */
  const [badgePeople, setBadgePeople] = useState<[PersonRecord, ...PersonRecord[]] | null>(null);
  /** Incremented to move the keyboard focus to the people search field. */
  const [searchFocusTick, setSearchFocusTick] = useState(0);

  const connected = Boolean(connection.status?.configured && connection.status.signedIn);
  const editorOpen = badgePeople !== null;

  useEffect(() => {
    document.title = t("meta.title");
  }, [t]);

  // Same shortcuts as NoctuList on desktop: Cmd/Ctrl+, opens settings, Cmd/Ctrl+F searches people.
  useEffect(() => {
    if (!connected || editorOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
      if (event.key === ",") {
        event.preventDefault();
        setPage("settings");
      } else if (event.key.toLowerCase() === "f") {
        event.preventDefault();
        setPage("people");
        setSearchFocusTick((tick) => tick + 1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [connected, editorOpen]);

  const openBadges = useCallback((people: PersonRecord[]) => {
    if (people.length > 0) setBadgePeople(people as [PersonRecord, ...PersonRecord[]]);
  }, []);
  const closeBadges = useCallback(() => setBadgePeople(null), []);

  if (!connection.ready) {
    return (
      <div className="splash" role="status" aria-label={t("common.loading")}>
        <span className="spinner" aria-hidden="true" />
      </div>
    );
  }

  if (!connected) {
    return (
      <>
        <WelcomePage
          connection={connection}
          themePref={themePref}
          onThemePrefChange={setThemePref}
          topoEnabled={topoEnabled}
        />
        <MandatoryUpdateDialog updates={updates} />
      </>
    );
  }

  return (
    <>
      <AppShell
        page={page}
        onNavigate={setPage}
        collapsed={railCollapsed}
        onCollapsedChange={setRailCollapsed}
        status={connection.status}
        onOpenConnection={() => {
          setSettingsSection("connection");
          setPage("settings");
        }}
        actions={<SyncPill sync={connection.sync} onSync={() => void connection.refresh()} />}
        banner={
          updateDismissed ? null : (
            <UpdateBanner updates={updates} onDismiss={() => setUpdateDismissed(true)} />
          )
        }
        topoEnabled={topoEnabled}
      >
        {/* The people page stays mounted so its search, filter and selection survive a visit to settings. */}
        <div className="page-slot" hidden={page !== "people"}>
          <PeoplePage
            people={connection.people}
            sync={connection.sync}
            onCreateBadges={openBadges}
            searchFocusTick={searchFocusTick}
          />
        </div>
        {/* Kept mounted too, so a batch export or print carries on while visiting another page. */}
        <div className="page-slot" hidden={page !== "cloakroom"}>
          <CloakroomPage />
        </div>
        {page === "settings" ? (
          <div className="page-slot">
            <SettingsPage
              section={settingsSection}
              onSectionChange={setSettingsSection}
              connection={connection}
              themePref={themePref}
              onThemePrefChange={setThemePref}
              topoEnabled={topoEnabled}
              onTopoEnabledChange={setTopoEnabled}
              updates={updates}
            />
          </div>
        ) : null}
      </AppShell>

      {badgePeople ? <IllustratorDialog people={badgePeople} onClose={closeBadges} /> : null}
      <MandatoryUpdateDialog updates={updates} />
    </>
  );
}

export default App;
