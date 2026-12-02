# Evolis command language — working notes

What `electron/printing/` relies on. Written from the Evolis programming guide (A5013 rev. E, 2003,
not redistributable, not in this repo) and from reading QZ Tray's open-source Evolis converter.
Nothing here has been confirmed on a Badgy200 yet; see "Unverified" below.

## Framing

A command is `ESC` (0x1B), ASCII text, parameters separated by `;`, then `CR` (0x0D).
Example: `ESC Ss CR`.

Replies are ASCII text terminated by NUL (0x00): `OK`, a value, or an error message.

## Raster

The card is always 648 × 1016 dots at 300 dpi: the landscape card (1016 × 648 px) turned to
portrait, sent line by line, 1016 lines of 648 dots.

| Panel | Command | Dot format | Payload |
|---|---|---|---|
| Yellow, magenta, cyan | `Db;<y\|m\|c>;128;<data>` | 7 bits per dot, packed back to back, MSB first; higher = more dye | 576 072 bytes |
| Black resin, overlay | `Db;<k\|o>;2;<data>` | 1 bit per dot, MSB first; 1 = resin / varnish applied | 82 296 bytes |

A `CR` follows the binary payload. The payload may itself contain 0x0D bytes: a reader must
count bytes, not search for `CR`.

Colour: `dye = (255 − channel) × 127 / 255`, with cyan from red, magenta from green,
yellow from blue.

## Sequence for one side (YMCKO)

1. `Pps;0` — printer-parameter supervision off
2. `Pwr;0` — no printer-side rotation
3. `Pr;ymcko` — ribbon type
4. `Wcb;k;0` — clear the black bitmap
5. `Ss` — start of sequence, then `Sr` — front side
6. `Db;y`, `Db;m`, `Db;c`, `Db;k`, `Db;o` — each download prints the previous panel
7. `Se` — prints the last panel and ejects the card

Steps 1–4 are set-up: we log a non-OK reply but carry on.

## Queries

| Command | Reply |
|---|---|
| `Rtp` | printer model |
| `Rsn` | serial number |
| `Rfv` | firmware version |
| `Rr` | ribbon type |
| `Rco;l` | approximate cards left on the ribbon |
| `Rlr;p` | card status (`NO CARD`, `ERR CARD`) |

Error replies mention the cover, the feeder or card, or the ribbon. `classifyReply` in
`job.cjs` matches on keywords rather than exact strings because the wording on current
firmware is not known.

## USB

Vendor ID `0x0f49` (Evolis). Product ID of the Badgy200: unknown, not filtered.
Expected to be a printer-class device (interface class 7) with a bulk OUT endpoint and,
for replies, a bulk IN endpoint.

## Measured on a real Badgy200 (2 December 2026, macOS)

A test card and a two-sided badge were printed with this code. What that established:

- **The command language is accepted as is.** `Pps;0`, `Pwr;0`, `Pr;ymcko`, `Wcb;k;0`, `Ss`, `Sr`,
  the five `Db` panels and `Se` print a card. No session commands are needed.
- **USB**: vendor `0x0f49`, product `0x0720`, one printer-class interface (class 7, subclass 1,
  protocol 2), bulk OUT endpoint 1, bulk IN endpoint 2. IEEE-1284 id `MFG:EVOLIS;MDL:Badgy200;CMD:MPL`.
- **The head is 260 dpi across the card**, 300 dpi along the feed. The printer still expects
  648-dot lines, but prints them at 260 dpi, so they span 63 mm and overflow the 54 mm card: the
  first print came out stretched by 300/260 and cut at the top and bottom. The image must be
  squeezed into the dots that land on the card — 562 of them, centred (rows 43 to 604) — and the
  rest left blank. `ipc.cjs` does this (`DEFAULT_LAYOUT`); both values are user-adjustable.
- **Status works, text answers do not.** `Pps;1` (the power-on default) makes the printer
  answer every USB read with a 23-byte binary frame:
  `00 00 00 10 | config | information | warning | error | 02 00 00` — a big-endian length (16)
  and four big-endian flag words, whose values are those of the Evolis SDK headers
  (e.g. warning `0x01000000` = feeder empty, information `0x00080000` = ribbon low).
  `status.cjs` decodes it. `Pps;0`, sent first by every print job, switches it off, which is
  why the printer looked mute after its first print.
- **Text queries get no answer**, with status on or off: `Rok`, `Echo;abc`, `Rfv`, `Rsn`, `Rtp`,
  `Rr`, `Rco;l`, `Rrt;count`, `Rrt;qty`, `Pps;read`, `Rsid`; with or without ESC; CR, CR LF or
  NUL; read before, during or after the write; after `Psmgr;1` and `Psid;0`; and not through
  the IEEE-1284 device id either. The official command guide
  (https://sdk.evolis.com/fcg/Guide-2636-badgy100-badgy200-access-apteo.html) says the ribbon
  tag holds the count (`Rrt;count`, prints available; `Rrt;qty`, capacity), so the printer
  knows it — we just do not know how to make it say so. Tried with an empty feeder and with cards loaded.
- **So model, serial and version come from the USB descriptors**, the state from the status
  frame. The exact ribbon count is not shown: a counter kept by the app would be wrong as
  soon as two computers share the printer.
- **Status frames seen**: feeder empty → warning `0x01000000`, information `0`; cards loaded →
  warning `0`, information `0x20000000` (card present in the feeder). Queries were retried in
  that ready state: still no answer.
- **A side that is already printed must never be printed again.** A card put back the wrong
  way round for its second side jammed: the ribbon stuck to the varnished surface. The printer
  then reported error `0x04000000` (ribbon error during printing), with information
  `0x02000000` (card in the print position). The panels sent after the failure were accepted
  instantly instead of blocking for seconds. `job.cjs` now reads the status after every card
  and reports such an error instead of announcing success.
- **The error stays latched until acknowledged.** After that failure the error word kept
  `0x04000000` with the card removed and the cover closed, and the printer silently discarded
  the next card (all panels accepted instantly). `Scs` ("clear status", official command guide)
  cleared it about two seconds later. `job.cjs` sends `Scs` before a card whenever the error
  word is set; warnings such as an open cover stay raised and still stop the card.
- **Flow control paces the job**: panel writes block while the previous panel prints
  (1 to 7 s each), so no pause is needed between cards. After the last card, 12 s are left for
  it to come out.
- Clockwise rotation was the right way up.

## Still unverified

1. A batch of several cards in a row (only single cards were printed).
2. The status frame with cards loaded, during printing and on error (only "feeder empty" was seen), and whether printing works with status left on, which would give a true end-of-card signal.
3. Colour rendering: usable, but light greys wash out; no ICC profile is applied.
4. The Windows transport (`usb-win.cjs`) has never been run.
5. How to obtain text answers, and with them the ribbon count from the ribbon's tag.
6. Edge alignment to the dot: the 562 / centred values come from measuring one printed card.

The diagnostic log (Settings › Printer) records what is needed to settle these.
