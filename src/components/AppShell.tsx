import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { NoctuListStatus } from "../types";
import { ChevronLeftIcon, ChevronRightIcon, HangerIcon, SettingsIcon, UsersIcon } from "./Icons";
import { TopoBackground } from "./TopoBackground";

export type Page = "people" | "cloakroom" | "settings";

type Props = {
  page: Page;
  onNavigate: (page: Page) => void;
  /** Rail reduced to icons. */
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
  status: NoctuListStatus | null;
  /** Opens the connection settings (the account block at the foot of the rail). */
  onOpenConnection: () => void;
  /** Controls at the end of the top bar, e.g. the sync pill. */
  actions?: ReactNode;
  /** Message shown above the page, e.g. an available update. */
  banner?: ReactNode;
  topoEnabled: boolean;
  children: ReactNode;
};

/**
 * Application frame, after NoctuList's desktop shell: a collapsible side rail, a top bar with the
 * page title, and the page over the animated background.
 */
export function AppShell({
  page,
  onNavigate,
  collapsed,
  onCollapsedChange,
  status,
  onOpenConnection,
  actions,
  banner,
  topoEnabled,
  children
}: Props) {
  const { t } = useTranslation();
  const items: Array<{ id: Page; label: string; icon: ReactNode }> = [
    { id: "people", label: t("nav.people"), icon: <UsersIcon size={22} /> },
    { id: "cloakroom", label: t("nav.cloakroom"), icon: <HangerIcon size={22} /> },
    { id: "settings", label: t("nav.settings"), icon: <SettingsIcon size={22} /> }
  ];
  const organisation = status?.orgId || t("connection.organisation");
  const toggleLabel = collapsed ? t("nav.expand") : t("nav.collapse");

  return (
    <div className="shell" data-rail={collapsed ? "collapsed" : "expanded"}>
      <aside className="rail">
        <div className="rail-head">
          <div className="rail-brand">
            <span className="brand-mark" aria-hidden="true" />
            <span className="rail-brand-name">{t("meta.title")}</span>
          </div>
          <button
            type="button"
            className="rail-toggle"
            onClick={() => onCollapsedChange(!collapsed)}
            aria-label={toggleLabel}
            title={toggleLabel}
          >
            {collapsed ? <ChevronRightIcon size={18} /> : <ChevronLeftIcon size={18} />}
          </button>
        </div>

        <nav className="rail-nav" aria-label={t("nav.label")}>
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              className="rail-item"
              aria-current={page === item.id ? "page" : undefined}
              onClick={() => onNavigate(item.id)}
              title={collapsed ? item.label : undefined}
            >
              {item.icon}
              <span className="rail-item-label">{item.label}</span>
            </button>
          ))}
        </nav>

        <button
          type="button"
          className="rail-account"
          onClick={onOpenConnection}
          title={t("connection.title")}
        >
          <span className="rail-account-dot" aria-hidden="true">
            {Array.from(organisation)[0]?.toUpperCase() ?? "?"}
          </span>
          <span className="rail-account-text">
            <strong>{organisation}</strong>
            <small>{status?.email || t("connection.signedOut")}</small>
          </span>
        </button>
      </aside>

      <div className="shell-main">
        <header className="topbar">
          <h1>{t(`nav.${page}`)}</h1>
          <div className="topbar-actions">{actions}</div>
        </header>
        <div className="shell-content">
          <TopoBackground enabled={topoEnabled} />
          <div className="shell-page">
            {banner}
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}
