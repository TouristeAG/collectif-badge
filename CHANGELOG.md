# Changelog

## 2.2.0

Numbered cloakroom cards and a clearer view of batch printing. Optional update.

- New Cloakroom page (Vestiaire) for numbered cloakroom cards: number list with ranges (`1, 2-5, 7`), colour presets that colour their own numbers automatically (on by default, with a per-colour summary of the cards), choice of typeface for the number, venue logo upload with transparency, drag-and-drop layout with a reset to the original model, show or hide the number and the logo on each face, front only or front + back (same design, its own design, or plain colour). Same exports (PNG, JPG, SVG, PDF, Badgy Studio) and Badgy200 printing as badges, single card or batch.
- Printing several badges now shows where the run stands: the stages (preparing, fronts, flip, backs, done), how many badges are out with the share done and the printing time left, and one small card per badge that fills half when its front is printed and fully when it is finished. The card being printed is highlighted, an interrupted one turns red, and long runs show the cards as dots.

## 2.1.0

Direct printing on the Evolis Badgy200, without any Evolis software. Mandatory update.

Printed on a real Badgy200 from macOS. Not yet tried on real hardware: printing from Windows, and batches of several cards in a row.

- "Print on the Badgy200…" in the badge editor's export menu: one person or a batch, front, back or both, with a guided flip of the stack.
- The app encodes each card itself and sends it over USB (macOS and Windows). No driver, no Badgy Premium Suite, no Badge Studio.
- The image is fitted to the Badgy200's 260 dpi print head, so it is neither stretched nor cut.
- The print dialog shows the printer's model, serial number, version and status, and warns when the feeder is empty, the cover is open or the ribbon is missing, finished or nearly finished.
- The printer's own status is read before every card: an empty feeder, an open cover or a missing or finished ribbon stops the card before anything is sent.
- The exact number of prints left on the ribbon is not readable from the printer yet, so it is not shown.
- The printer's status is read again after every card, so a ribbon error or a jam is reported instead of a false "done".
- After a failed card, the app clears the printer's error itself when printing resumes.
- Clearer instructions for turning the cards over, with a warning never to print an already printed side.
- If printing stops, it can resume with the remaining cards.
- New Settings › Printer page: printer, test card, alignment, colour and direction settings, flipping mode, diagnostic log, virtual printer for rehearsal.
- Closing the window now quits the app on macOS too. If the window crashes, the app says so and offers to reopen it.
- Fixed: with several people open in the editor, going back to someone could lose their photo and make a batch export or print fail.
- Existing exports are unchanged.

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
