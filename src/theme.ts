import { useCallback, useEffect, useState } from "react";

/** Appearance preference. "auto" follows the operating system. */
export type ThemePref = "auto" | "light" | "dark";
export type ResolvedTheme = "light" | "dark";

const THEME_KEY = "cb-theme";
/** Key written by versions up to 1.5.0 ("light" | "dark"); read once so the choice survives the update. */
const LEGACY_THEME_KEY = "theme";
/** Fired on `window` after the resolved theme is applied, so the WebGL background can re-read its colours. */
export const THEME_CHANGE_EVENT = "cb-themechange";

const darkQuery =
  typeof window !== "undefined" && window.matchMedia
    ? window.matchMedia("(prefers-color-scheme: dark)")
    : null;

function isThemePref(value: unknown): value is ThemePref {
  return value === "auto" || value === "light" || value === "dark";
}

export function getThemePref(): ThemePref {
  try {
    const stored = localStorage.getItem(THEME_KEY);
    if (isThemePref(stored)) return stored;
    const legacy = localStorage.getItem(LEGACY_THEME_KEY);
    if (legacy === "light" || legacy === "dark") return legacy;
  } catch {
    /* storage unavailable: fall through to auto */
  }
  return "auto";
}

export function resolveTheme(pref: ThemePref): ResolvedTheme {
  if (pref === "light" || pref === "dark") return pref;
  return darkQuery?.matches ? "dark" : "light";
}

/** Writes `data-theme` on <html> and notifies listeners. */
export function applyTheme(pref: ThemePref = getThemePref()): ResolvedTheme {
  const resolved = resolveTheme(pref);
  const root = document.documentElement;
  root.setAttribute("data-theme", resolved);
  root.style.colorScheme = resolved;
  window.dispatchEvent(new CustomEvent(THEME_CHANGE_EVENT, { detail: { theme: resolved, pref } }));
  return resolved;
}

export function setThemePref(pref: ThemePref): void {
  try {
    localStorage.setItem(THEME_KEY, pref);
  } catch {
    /* the theme still applies for this session */
  }
  applyTheme(pref);
}

export function useThemePref(): [ThemePref, (pref: ThemePref) => void] {
  const [pref, setPref] = useState<ThemePref>(getThemePref);

  useEffect(() => {
    if (!darkQuery) return;
    const onSystemChange = () => {
      if (getThemePref() === "auto") applyTheme("auto");
    };
    darkQuery.addEventListener("change", onSystemChange);
    return () => darkQuery.removeEventListener("change", onSystemChange);
  }, []);

  const update = useCallback((next: ThemePref) => {
    setPref(next);
    setThemePref(next);
  }, []);

  return [pref, update];
}
