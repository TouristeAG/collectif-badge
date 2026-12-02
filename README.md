# Collectif Badgé

Desktop app (macOS and Windows) that makes the badges of a **NoctuList** organisation.

- Reads volunteers and guests, with their profile photos, from NoctuList.
- Designs double-sided badges: cover on the front; name, role, photo, venue logos and QR code on the back.
- Exports PNG, JPG, SVG, PDF and Badgy Studio (`.bs`) files, one person or a whole batch.
- Prints straight to an Evolis Badgy200 over USB, with no Evolis software installed.

The interface follows NoctuList PC Edition: Sunset Mist palette (light, dark, automatic), Nunito, side rail, animated topographic background.

## Using the app

1. **Join the organisation.** In NoctuList, open Settings › Sync and show the "Invite other devices" QR code. In Collectif Badgé, scan it with the camera or paste the configuration code (`noctulist-fb:…`).
2. **Sign in with Google**, using an account the organisation allows. Sign-in opens in the browser.
3. **Pick people.** People load on launch; the pill in the top bar shows the sync state and reloads on click. Search, filter by category, tick several people for a batch.
4. **Make badges.** "Make badge" (or a double-click) opens the editor. The NoctuList profile photo is used by default; a local photo can replace it for one badge.

The QR code on the back of a badge encodes the person's NoctuList ID — the same one NoctuList scans at the door. Never print an organisation join QR on a badge.

**Cloakroom cards** (Vestiaire, under People) makes the numbered cards handed out against a coat. Type the numbers as a list (`1, 2-5, 7` gives 1, 2, 3, 4, 5, 7), pick a background colour or save colour presets (a preset can own numbers, e.g. `1-100` green: with "Automatic colour by number", on by default, those cards take its colour and the others keep the chosen colour; the list shows which colour each card gets), pick the number's typeface, upload the venue logo (transparent PNG, SVG or WebP; kept on this computer), and drag the number and logo in the preview ("Reset layout" restores the original Badgy model). The number and the logo can each be hidden, face by face. Front only by default; a back can repeat the front, have its own design (by default the logo alone, large) or be a plain colour. Export and printing work as for badges, one card or a whole batch.

Settings hold four pages: **Connection** (organisation, account, sign out), **Printer** (direct printing, test card, alignment, diagnostics), **Appearance** (theme, animated background, language) and **About** (version, updates).

## Printing on a Badgy200

Collectif Badgé talks to the printer itself: no Evolis driver, no Badgy Premium Suite, no Badge Studio. Plug the Badgy200 in over USB and switch it on; nothing else is installed, nothing starts with the computer, and closing the window quits the app.

Printing works on macOS with a real Badgy200 (single cards, one or both sides). Not yet tried: a batch of several cards in a row, and the Windows version.

To print: in the badge editor, open the export menu and choose **Print on the Badgy200…**. The dialog shows the printer's model, serial number, version and status. Pick the sides, load blank cards, and follow the dialog. The Badgy200 prints one side at a time, so for both sides the app prints the fronts, asks you to turn the stack over, then prints the backs. If printing stops (empty feeder, open cover, unplugged cable), **Resume the remaining cards** carries on without reprinting what already came out.

The printer reports its own state (ready, feeder empty, cover open, ribbon missing, finished or nearly finished), which is the same whichever computer is plugged in, and the app checks it before every card. The exact number of prints left on the ribbon is not readable from the printer yet, so it is not shown; the printer's own "ribbon nearly finished" alert is. A card printed on both sides uses two ribbon prints.

**Settings › Printer** also holds:

- **Test card**: edge frames, colour bands, a grey ramp, small text and an arrow marking the top.
- **Alignment**: image height and vertical shift, if the image is cut or leaves a white band.
- **Rendering**: crisp black, brightness, contrast, mid-tones, image direction.
- **Front and back**: flipping by batch or card by card, and the order of the backs.
- **Diagnostics**: save the log of what was sent and what the printer answered (no images, no names), and a virtual printer that saves each card as an image, to rehearse without hardware.

How it works, what was measured on the real printer and what is still unverified: [docs/printing/evolis-protocol.md](docs/printing/evolis-protocol.md).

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
| `npm test` | Unit tests of the printing code (`electron/printing/`) |

### Previewing without Electron

NoctuList is only reachable from the desktop process. To work on the interface in a plain browser, run `npm run dev:web` and open `http://localhost:5173/?mock`: a simulated desktop API serves sample people and a simulated printer. Other scenarios: `?mock=welcome`, `?mock=signin`, `?mock=error`, `?mock=update`, `?mock=mandatory`, and for printing `?mock=noprinter`, `?mock=nousb`, `?mock=printerror`, `?mock=mono`, `?mock=lowribbon`, `?mock=nocards` (see `src/dev/mockElectronApi.ts`). The mock is never part of a production build.

## Project layout

```
electron/            Desktop process: window, updater, NoctuList sign-in and reading
  main.cjs             window, IPC, update check
  preload.cjs          bridge exposed to the renderer as window.electronAPI
  firebase-*.cjs       organisation code, Google sign-in, people and photos
  printing/            direct printing: Evolis command encoder, print job, diagnostics
    transport/           USB on macOS (usb-mac.cjs), USB on Windows (usb-win.cjs), virtual printer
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
