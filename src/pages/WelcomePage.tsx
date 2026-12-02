import { useState } from "react";
import { useTranslation } from "react-i18next";
import { JoinCodeForm } from "../components/JoinCodeForm";
import { AutoThemeIcon, CheckIcon, MoonIcon, SunIcon } from "../components/Icons";
import { TopoBackground } from "../components/TopoBackground";
import type { NoctuListConnection } from "../hooks/useNoctuList";
import type { ThemePref } from "../theme";

type Props = {
  connection: NoctuListConnection;
  themePref: ThemePref;
  onThemePrefChange: (pref: ThemePref) => void;
  topoEnabled: boolean;
};

const THEME_CYCLE: ThemePref[] = ["auto", "light", "dark"];

/**
 * First-run screen: link this computer to a NoctuList organisation (step 1), then sign in with
 * Google (step 2). Also shown again when the session has expired.
 */
export function WelcomePage({ connection, themePref, onThemePrefChange, topoEnabled }: Props) {
  const { t, i18n } = useTranslation();
  const { status, busy, available } = connection;
  const configured = Boolean(status?.configured);
  const [signInError, setSignInError] = useState<{ message: string; detail: string } | null>(null);

  const nextTheme = THEME_CYCLE[(THEME_CYCLE.indexOf(themePref) + 1) % THEME_CYCLE.length];
  const otherLanguage = i18n.language === "fr" ? "en" : "fr";

  async function signIn() {
    setSignInError(null);
    try {
      await connection.signIn();
    } catch (e) {
      setSignInError({
        message: t("welcome.signInFailed"),
        detail: e instanceof Error ? e.message : ""
      });
    }
  }

  async function changeOrganisation() {
    setSignInError(null);
    try {
      await connection.clearOrganisation();
    } catch {
      /* the stored code stays; the user can retry */
    }
  }

  return (
    <div className="welcome">
      <TopoBackground enabled={topoEnabled} />

      <div className="welcome-top">
        <button
          type="button"
          className="welcome-language"
          onClick={() => void i18n.changeLanguage(otherLanguage)}
          aria-label={t("settings.languageTitle")}
        >
          {otherLanguage.toUpperCase()}
        </button>
        <button
          type="button"
          className="icon-button"
          onClick={() => onThemePrefChange(nextTheme)}
          aria-label={t(`settings.theme_${themePref}`)}
          title={t(`settings.theme_${themePref}`)}
        >
          {themePref === "auto" ? <AutoThemeIcon size={18} /> : themePref === "light" ? <SunIcon size={18} /> : <MoonIcon size={18} />}
        </button>
      </div>

      <main className="welcome-card">
        <div className="brand-mark brand-mark--large" role="img" aria-label={t("meta.brandLogoAlt")} />
        <h1>{t("meta.title")}</h1>
        <p className="welcome-lead">{t("welcome.lead")}</p>

        <ol className="steps" aria-label={t("welcome.stepsLabel")}>
          <li className="step" data-state={configured ? "done" : "current"}>
            <span className="step-index">{configured ? <CheckIcon size={14} /> : "1"}</span>
            {t("welcome.stepOrganisation")}
          </li>
          <li className="step" data-state={configured ? "current" : "todo"}>
            <span className="step-index">2</span>
            {t("welcome.stepAccount")}
          </li>
        </ol>

        {!available ? (
          <p className="notice" role="status">
            {t("welcome.desktopOnly")}
          </p>
        ) : !configured ? (
          <section className="welcome-step">
            <h2>{t("welcome.organisationTitle")}</h2>
            <p className="welcome-step-body">{t("welcome.organisationBody")}</p>
            <JoinCodeForm busy={busy} onSubmit={connection.saveJoinCode} />
          </section>
        ) : (
          <section className="welcome-step">
            <h2>{t("welcome.accountTitle")}</h2>
            <p className="welcome-step-body">{t("welcome.accountBody")}</p>

            <div className="welcome-organisation">
              <div className="welcome-organisation-text">
                <span className="field-label">{t("connection.organisation")}</span>
                <strong>{status?.orgId || "—"}</strong>
              </div>
              <button type="button" className="link-button" disabled={busy} onClick={() => void changeOrganisation()}>
                {t("welcome.changeOrganisation")}
              </button>
            </div>

            {!status?.hasJoinSecrets ? (
              <p className="notice-error" role="alert">
                {t("welcome.incompleteCode")}
              </p>
            ) : null}

            <button type="button" className="primary welcome-sign-in" disabled={busy} onClick={() => void signIn()}>
              {busy ? <span className="spinner spinner--small spinner--on-primary" aria-hidden="true" /> : null}
              {busy ? t("welcome.signingIn") : t("welcome.signIn")}
            </button>
            {busy ? <p className="hint welcome-centered">{t("welcome.signInBrowserHint")}</p> : null}

            {signInError ? (
              <p className="notice-error" role="alert">
                {signInError.message}
                {signInError.detail ? <small className="notice-detail">{signInError.detail}</small> : null}
              </p>
            ) : null}
          </section>
        )}
      </main>
    </div>
  );
}
