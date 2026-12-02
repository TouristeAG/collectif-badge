# Changelog

## 2.0.0

Complete redesign to match NoctuList PC Edition.

- New interface: Sunset Mist palette (light, dark, automatic), Nunito, collapsible side rail, animated topographic background.
- NoctuList is the only source of people. A two-step welcome screen (organisation code, then Google sign-in) replaces the setup card.
- People load on launch; a sync pill in the top bar replaces the refresh buttons.
- People list: search, category chips with counts, NoctuList profile photos, cleaner detail panel, selection bar for batches.
- Settings reduced to Connection, Appearance and About.
- Badge editor restyled; the printed badge is unchanged. The NoctuList photo now loads as soon as the editor opens.
- Removed: Google Sheets backend, Canva export, local network sharing, web/API mode.

## 1.5.0

Firebase / NoctuList roster, collapsible setup, hidden join QR, photo X-axis fix, manual reload, automated multi-platform GitHub Releases.

**Publishing:** commit `version.json` + `package.json` to `main`, tag `1.5.0`, then let `.github/workflows/release.yml` attach the three installers. Do not raise `minRequiredVersion` unless this update must be forced.

## 0.0.5

3D card flip animation.
