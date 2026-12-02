# Collectif Badgé

Desktop app (macOS and Windows) that makes the badges of a **NoctuList** organisation.

- Reads volunteers and guests, with their profile photos, from NoctuList.
- Designs double-sided badges: cover on the front; name, role, photo, venue logos and QR code on the back.
- Exports PNG, JPG, SVG, PDF and Badgy Studio (`.bs`) files, one person or a whole batch.

The interface follows NoctuList PC Edition: Sunset Mist palette (light, dark, automatic), Nunito, side rail, animated topographic background.

## Using the app

1. **Join the organisation.** In NoctuList, open Settings › Sync and show the "Invite other devices" QR code. In Collectif Badgé, scan it with the camera or paste the configuration code (`noctulist-fb:…`).
2. **Sign in with Google**, using an account the organisation allows. Sign-in opens in the browser.
3. **Pick people.** People load on launch; the pill in the top bar shows the sync state and reloads on click. Search, filter by category, tick several people for a batch.
4. **Make badges.** "Make badge" (or a double-click) opens the editor. The NoctuList profile photo is used by default; a local photo can replace it for one badge.

The QR code on the back of a badge encodes the person's NoctuList ID — the same one NoctuList scans at the door. Never print an organisation join QR on a badge.

Settings hold three pages: **Connection** (organisation, account, sign out), **Appearance** (theme, animated background, language) and **About** (version, updates).

## Development

Requires Node.js 22 or later.

```bash
npm install
npm run dev
```

`npm run dev` starts Vite and Electron together. Other scripts:

| Script | What it does |
| --- | --- |
| `npm run dev:web` | Vite only, on port 5173 |
| `npm run start` | Electron against the dev server, or `dist/` if it is not running |
| `npm run build:web` | Type-check and build the renderer into `dist/` |
| `npm run build` | Renderer build, then installers in `release/` |
| `npm run lint` | ESLint |

### Previewing without Electron

NoctuList is only reachable from the desktop process. To work on the interface in a plain browser, run `npm run dev:web` and open `http://localhost:5173/?mock`: a simulated desktop API serves sample people. Other scenarios: `?mock=welcome`, `?mock=signin`, `?mock=error`, `?mock=update`, `?mock=mandatory` (see `src/dev/mockElectronApi.ts`). The mock is never part of a production build.

## Project layout

```
electron/            Desktop process: window, updater, NoctuList sign-in and reading
  main.cjs             window, IPC, update check
  preload.cjs          bridge exposed to the renderer as window.electronAPI
  firebase-*.cjs       organisation code, Google sign-in, people and photos
src/
  App.tsx              routing between welcome, shell pages and the badge editor
  pages/               WelcomePage, PeoplePage, SettingsPage
  components/          shell, shared controls, BadgeIllustrator (the editor)
  hooks/               NoctuList connection, profile photos, updates, preferences
  lib/                 people filtering, relative time, error text
  styles/              tokens.css (design tokens), app.css, illustrator.css
  locales/             fr.json, en.json
  assets/              fonts (Nunito, OFL), venue logos, badge cover
scripts/             build, packaging and signing helpers
```

### Design tokens

`src/styles/tokens.css` mirrors NoctuList's Sunset Mist theme. Colours are CSS variables (`--primary`, `--secondary-container`, `--surface`, `--line`, …) that flip under `:root[data-theme="dark"]`; style new UI with them rather than with literal colours. The badge itself keeps its own fonts (Archivo Black, Archivo Narrow) and colours, chosen in the editor.

### Badge cover and venue logos

Bundled from source so they ship in the app:

- `src/assets/logo/collectifnocturne.png` — front cover and Collectif mask
- `src/assets/logo/legroove-logo.png` — Le Groove mask
- `src/assets/logo/logo_terreau.png` — Le Terreau mask

Replace a file and rebuild; positions stay the same.

## Sign-in setup (organisation admins)

The Web OAuth client of the organisation's Google project must allow these redirect URIs:
`http://localhost:8889/Callback`, and the same on ports `8888`, `8765`, `9090` and `8890`.

## Build and release

```bash
npm run build
```

- macOS: `CollectifBadge-<version>-arm64.dmg` and `-x64.dmg`
- Windows: `CollectifBadge-<version>-x64.exe`

To publish: bump `version.json`, commit it to `main` with the synced `package.json`, and push a version tag. GitHub Actions builds macOS and Windows and publishes the GitHub Release. Details in [`.github/PUBLISHING.md`](.github/PUBLISHING.md).

macOS builds are ad-hoc signed, not notarised. If the app does not open after installation, run the bundled helper once:

```bash
sudo zsh "/Applications/Collectif Badge.app/Contents/Resources/scripts/sign-and-allow.sh"
```
