# Impression directe sur Badgy200 — plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Imprimer les badges depuis Collectif Badgé sur une Evolis Badgy200 en USB, sur macOS et Windows, sans aucun logiciel Evolis.

**Architecture:** Le rendu capture recto et verso en PNG et les confie au processus principal. Celui-ci les convertit lui-même dans le langage de commandes Evolis (`electron/printing/encoder.cjs`), déroule un travail carte par carte (`job.cjs`) et écrit les octets par un transport interchangeable : libusb sur macOS, `usbprint.sys` sur Windows, ou un simulateur qui redessine les faces en PNG. Tout ce qui précède le câble USB est vérifié par des tests automatiques et par l'imprimante virtuelle.

**Tech Stack:** Electron 41 (processus principal en CommonJS), React 19, TypeScript 5.9, Vite 8, i18next, `node:test`, paquets npm `usb` (libusb) et `koffi` (FFI).

**Spec:** `docs/superpowers/specs/2026-12-02-impression-directe-badgy-design.md`

## Global Constraints

- Aucun code ni binaire Evolis dans le dépôt ou dans l'app. `Evolis.java` (QZ Tray, LGPL) et le guide Evolis servent de référence de lecture, rien n'en est copié. Le guide PDF n'entre pas dans le dépôt.
- Nouvelles dépendances npm autorisées : `usb` et `koffi`, en `dependencies`. Aucune autre.
- Code du processus principal en CommonJS `.cjs` sous `electron/printing/`. Tests à côté, en `*.test.cjs`, lancés par `npm test` (`node --test electron/printing/`).
- `usb` et `koffi` sont chargés à la demande (`require` dans une fonction, sous `try`). Leur absence ou leur échec ne doit jamais empêcher l'app de démarrer.
- Image d'une face : 1016 × 648 px RGBA paysage en entrée de l'encodeur ; 648 × 1016 points envoyés.
- Ruban : YMCKO uniquement. Niveaux Y/M/C : 128 (7 bits). K et O : 1 bit.
- Identifiant USB fabricant : `0x0f49`. L'identifiant produit n'est pas filtré.
- Journal : jamais de données d'image, jamais de nom de personne. Les cartes y sont désignées par leur rang (« carte 3 »).
- Rien ne s'inscrit au démarrage du système, aucune icône de barre de menus, aucun processus ne survit à la fermeture, aucun droit administrateur.
- Textes d'interface en FR et EN (`src/locales/fr.json`, `en.json`), sous la clé `print.*`. L'impression porte la mention « Expérimental ».
- Les exports existants (PNG, JPG, SVG, PDF, `.bs`) ne changent pas.
- Pas de changement de `version.json`, pas de release, pas de `git push`.
- Pas de commit sans demande de Leonardo. Les étapes « Commit » de ce plan sont donc remplacées par « Point d'étape » : lancer `npm test` et `npm run lint`.
- Ne jamais annoncer que l'impression fonctionne sur une vraie Badgy200 : ce n'est pas vérifiable ici.

## Review Focus

- Imprimante débranchée au milieu d'un lot : le travail s'arrête avec un message clair, les cartes déjà sorties restent marquées sorties, « Reprendre » fonctionne après rebranchement. → Tâche 4.
- Imprimante qui ne répond jamais (aucune réponse aux requêtes) : l'impression se poursuit quand même, à cadence fixe, et le journal le note. → Tâche 4.
- Image reçue avec transparence, ou d'une taille inattendue : composée sur blanc dans le premier cas, refusée avec une erreur explicite dans le second ; jamais un flux décalé. → Tâches 2 et 7.
- Module natif introuvable (empaquetage, architecture) : l'app démarre, la fenêtre d'impression explique que l'USB est indisponible, l'imprimante virtuelle reste utilisable. → Tâches 5 et 7.
- Fenêtre fermée pendant une impression : confirmation ; si l'utilisateur confirme, l'annulation attend la fin de la carte en cours. → Tâche 10.

## Fichiers

```
electron/printing/
  protocol.cjs        cadrage des commandes, compactage de bits, constantes
  encoder.cjs         image RGBA → flux d'octets d'une face
  simulator.cjs       flux d'octets → commandes + image RGBA (inverse de l'encodeur)
  job.cjs             plan des étapes, déroulé, réponses, annulation, reprise
  diagnostics.cjs     journal de session
  transport/
    index.cjs         choix du transport, liste des imprimantes
    simulator.cjs     imprimante virtuelle
    usb-libusb.cjs    macOS
    usb-win.cjs       Windows
  ipc.cjs             canaux printer:*, stockage des faces, conversion PNG
  *.test.cjs
docs/printing/evolis-protocol.md   notes de protocole, avec nos mots
src/lib/printSettings.ts           réglages d'impression (localStorage)
src/lib/testCard.ts                mire de test
src/components/PrintDialog.tsx
src/pages/SettingsPage.tsx         + section Imprimante
```

---

### Task 1: Protocole — cadrage et compactage

**Files:**
- Create: `electron/printing/protocol.cjs`, `electron/printing/protocol.test.cjs`, `docs/printing/evolis-protocol.md`
- Modify: `package.json` (script `"test": "node --test electron/printing/"`)

**Interfaces — Produces:**
- `CARD = { WIDTH: 1016, HEIGHT: 648, DOTS_PER_LINE: 648, LINES: 1016 }`
- `PANEL_BYTES = { COLOR: 576072, MONO: 82296 }`
- `command(text: string): Buffer` → `ESC` + texte + `CR`
- `panelCommand(panel: "y"|"m"|"c"|"k"|"o", levels: 128|2, data: Buffer): Buffer` → `ESC Db;<panel>;<levels>;` + données + `CR`
- `pack7(values: Uint8Array): Buffer` — valeurs 0–127, compactées 7 bits, poids fort d'abord, sans bourrage entre valeurs ; dernier octet complété par des zéros
- `unpack7(data: Buffer, count: number): Uint8Array`
- `pack1(bits: Uint8Array): Buffer` — 0/1 par point, poids fort d'abord ; `unpack1(data, count)`
- `parseReplies(chunk: Buffer): { replies: string[], rest: Buffer }` — réponses ASCII terminées par `0x00`

- [ ] **Step 1 : lire les références avant qu'elles ne disparaissent.** Elles sont dans `/private/tmp/claude-503/-Users-leonardomondada--claude-spares-spare-R7rpvs/f71108d4-4d47-40ab-930c-db860f513593/scratchpad/src/` : `Programming_Guide_A5013_RevE.pdf` (p. 4-7, 14, 19-25, 31-46, 69), `Evolis.java`, `evolis-driver.pl`, `Parallel.pm`. Rédiger `docs/printing/evolis-protocol.md` avec nos mots : cadrage, format des cinq couches, séquence, réponses, requêtes d'état, et la liste « non vérifié sur Badgy200 » de la spec. Si le dossier a disparu, s'appuyer sur la section « Contraintes et faits établis » de la spec.

- [ ] **Step 2 : écrire les tests qui échouent**

```js
test("command frames with ESC and CR", () => {
  assert.deepEqual(command("Ss"), Buffer.from([0x1b, 0x53, 0x73, 0x0d]));
});
test("pack7 packs 8 values into 7 bytes, MSB first", () => {
  assert.deepEqual(pack7(Uint8Array.of(127, 0, 127, 0, 127, 0, 127, 0)),
    Buffer.from([0xfe, 0x03, 0xf8, 0x0f, 0xe0, 0x3f, 0x80]));
});
test("pack7 of a full panel is 576072 bytes", () => {
  assert.equal(pack7(new Uint8Array(1016 * 648)).length, 576072);
});
test("pack7/unpack7 round-trip", () => { /* 1000 valeurs pseudo-aléatoires 0..127 */ });
test("pack1 packs MSB first; full panel is 82296 bytes", () => {
  assert.deepEqual(pack1(Uint8Array.of(1,0,0,0,0,0,0,1, 1)), Buffer.from([0x81, 0x80]));
  assert.equal(pack1(new Uint8Array(1016 * 648)).length, 82296);
});
test("panelCommand wraps data", () => {
  const b = panelCommand("y", 128, Buffer.from([1, 2]));
  assert.equal(b.subarray(0, 10).toString("latin1"), "\x1bDb;y;128;");
  assert.deepEqual(b.subarray(10), Buffer.from([1, 2, 0x0d]));
});
test("parseReplies splits on NUL and keeps the remainder", () => {
  assert.deepEqual(parseReplies(Buffer.from("OK\0ERR")), { replies: ["OK"], rest: Buffer.from("ERR") });
});
```

- [ ] **Step 3 :** `npm test` → échec (module absent).
- [ ] **Step 4 :** implémenter `protocol.cjs`.
- [ ] **Step 5 :** `npm test` → tout passe. Point d'étape.

---

### Task 2: Encodeur d'une face

**Files:** Create `electron/printing/encoder.cjs`, `electron/printing/encoder.test.cjs`

**Interfaces:**
- Consumes: Task 1.
- Produces:
  - `DEFAULT_ENCODE_OPTIONS = { rotation: "cw", resinBlack: true, blackThreshold: 16, brightness: 0, contrast: 0, gamma: 1 }`
  - `rotateToPortrait(rgba: Uint8Array, rotation: "cw"|"ccw"): Uint8Array` — 1016 × 648 → 648 × 1016. En `"cw"`, le pixel source (0, 0) arrive en (647, 0).
  - `separate(rgbaPortrait: Uint8Array, opts): { y, m, c: Uint8Array /*0..127*/, k, o: Uint8Array /*0|1*/ }`
  - `encodeFace(rgba: Uint8Array, opts?: Partial<typeof DEFAULT_ENCODE_OPTIONS>): { setup: Buffer[], start: Buffer, panels: Array<{ name: "y"|"m"|"c"|"k"|"o", bytes: Buffer }>, end: Buffer }`
  - Erreur `PrintImageError` si `rgba.length !== 1016 * 648 * 4`.

Règles de `separate`, dans cet ordre, par pixel :
1. Composer sur blanc avec l'alpha.
2. Appliquer luminosité (−100..100, décalage), contraste (−100..100, autour de 128), gamma, puis borner 0..255.
3. Si `resinBlack` et R, G, B tous ≤ `blackThreshold` : `k = 1`, `y = m = c = 0`. Le test porte sur le pixel **après** l'étape 1 et **avant** l'étape 2 (les réglages couleur ne doivent pas faire basculer du texte noir hors de la résine).
4. Sinon `c = round((255 − R) × 127 / 255)`, `m` avec G, `y` avec B, `k = 0`.
5. `o = 1` partout.

Contenu de `encodeFace` : `setup = [Pps;0, Pwr;0, Pr;ymcko, Wcb;k;0]`, `start = Ss` suivi de `Sr`, `panels` dans l'ordre y, m, c, k, o (chacun un `panelCommand`), `end = Se`.

- [ ] **Step 1 : tests qui échouent**

```js
const W = 1016, H = 648;
const solid = (r, g, b, a = 255) => { const p = new Uint8Array(W*H*4); for (let i = 0; i < p.length; i += 4) p.set([r,g,b,a], i); return p; };

test("white card: no ink, full varnish", () => {
  const s = separate(rotateToPortrait(solid(255,255,255), "cw"), DEFAULT_ENCODE_OPTIONS);
  assert.ok(s.y.every(v => v === 0) && s.m.every(v => v === 0) && s.c.every(v => v === 0) && s.k.every(v => v === 0));
  assert.ok(s.o.every(v => v === 1));
});
test("pure red: full yellow and magenta, no cyan", () => { /* y=127, m=127, c=0, k=0 */ });
test("pure black goes to resin only", () => { /* k=1, y=m=c=0 */ });
test("resinBlack off: black is full y, m, c and k stays 0", () => {});
test("transparent pixels print as white", () => { /* solid(0,0,0,0) → aucune encre */ });
test("near-black text stays resin whatever the colour settings", () => { /* brightness: 60 → k toujours 1 */ });
test("cw rotation moves source (0,0) to (647,0); ccw moves it to (0,1015)", () => {});
test("encodeFace panel sizes and order", () => {
  const f = encodeFace(solid(255,255,255));
  assert.deepEqual(f.panels.map(p => p.name), ["y","m","c","k","o"]);
  assert.equal(f.panels[0].bytes.length, "\x1bDb;y;128;".length + 576072 + 1);
  assert.equal(f.panels[3].bytes.length, "\x1bDb;k;2;".length + 82296 + 1);
  assert.equal(Buffer.concat(f.setup).toString("latin1"), "\x1bPps;0\r\x1bPwr;0\r\x1bPr;ymcko\r\x1bWcb;k;0\r");
  assert.equal(f.start.toString("latin1"), "\x1bSs\r\x1bSr\r");
  assert.equal(f.end.toString("latin1"), "\x1bSe\r");
});
test("wrong image size throws PrintImageError", () => {
  assert.throws(() => encodeFace(new Uint8Array(100)), { name: "PrintImageError" });
});
```

- [ ] **Step 2 :** `npm test` → échec. **Step 3 :** implémenter. **Step 4 :** `npm test` → passe. Point d'étape.

---

### Task 3: Simulateur (décodeur)

**Files:** Create `electron/printing/simulator.cjs`, `electron/printing/simulator.test.cjs`

**Interfaces:**
- Consumes: Tasks 1-2.
- Produces:
  - `class StreamDecoder { push(chunk: Buffer): Array<DecodedEvent> }` où `DecodedEvent` est `{ type: "command", text: string }` ou `{ type: "panel", name, levels, data: Buffer }` ou `{ type: "card", rgba: Uint8Array /*1016×648 paysage*/, commands: string[] }` (émis à `Se`).
  - `decodeFace(bytes: Buffer, rotation: "cw"|"ccw"): { commands: string[], rgba: Uint8Array }`

Le décodeur lit par longueur (pas en cherchant `CR`, qui peut apparaître dans les données) : après `Db;<p>;128;` il consomme exactement 576 072 octets puis un `CR` ; après `Db;<p>;2;`, 82 296 puis un `CR`. Reconstruction : `R = 255 − round(c × 255 / 127)`, etc. ; un point `k = 1` devient noir. Il accepte des morceaux de taille quelconque.

- [ ] **Step 1 : tests qui échouent**

```js
test("round-trip: decoded image equals source within quantisation", () => {
  /* image test : 4 bandes rouge/vert/bleu/noir + dégradé gris ; encodeFace → concat → decodeFace ;
     chaque canal à ±2 près, pixels noirs exactement noirs */
});
test("decoder survives arbitrary chunking", () => { /* mêmes octets poussés par blocs de 1, 7, 4096, 65536 → même résultat */ });
test("a CR byte inside panel data does not end the panel", () => {});
test("command list is in order", () => {
  /* ["Pps;0","Pwr;0","Pr;ymcko","Wcb;k;0","Ss","Sr","Db;y;128","Db;m;128","Db;c;128","Db;k;2","Db;o;2","Se"] */
});
test("ccw round-trip also restores the source", () => {});
```

- [ ] **Step 2 :** échec. **Step 3 :** implémenter. **Step 4 :** passe. Point d'étape.

---

### Task 4: Travail d'impression

**Files:** Create `electron/printing/job.cjs`, `electron/printing/job.test.cjs`

**Interfaces:**
- Consumes: Task 2 (`encodeFace`), Task 1 (`parseReplies`, `command`), un transport (Task 5) et un journal (Task 6), tous deux injectés.
- Transport attendu : `{ open(): Promise<void>, write(buf: Buffer): Promise<void>, read(timeoutMs: number): Promise<Buffer> /*vide si rien*/, close(): Promise<void> }`
- Journal attendu : `{ log(event: string, data?: object): void }`
- Produces:
  - `planSteps(cardIds: string[], opts: { sides: "both"|"front"|"back", flipMode: "batch"|"perCard", backOrder: "reversed"|"same" }): Step[]` avec `Step = { type: "print", cardId, side: "front"|"back" } | { type: "flip" }`
  - `TIMEOUTS = { QUERY_MS: 1500, SETUP_REPLY_MS: 500, PANEL_REPLY_MS: 20000, CARD_DONE_MS: 120000, MUTE_CARD_DELAY_MS: 45000 }`
  - `class PrintJob extends EventEmitter` :
    - `constructor({ id, cardIds, steps, getFace: (cardId, side) => Promise<Uint8Array /*RGBA*/>, transport, log, encodeOptions, timeouts? })`
    - `run(): Promise<void>` — avance jusqu'à la fin, une étape `flip`, une erreur ou une annulation
    - `continueAfterFlip(): Promise<void>`, `resume(): Promise<void>` (repart de la première étape `print` non sortie), `cancel(): void` (effet entre deux cartes)
    - `snapshot(): { id, state: "idle"|"printing"|"awaitingFlip"|"error"|"cancelled"|"done", steps: Array<Step & { status: "todo"|"printing"|"done"|"failed" }>, current: number, error: null | { code: "cover"|"feeder"|"ribbon"|"card"|"io"|"image"|"unknown", raw: string }, printerInfo: { model, firmware, ribbon, cardsLeft } | null, mute: boolean }`
    - émet `"change"` avec `snapshot()` à chaque transition.
  - `classifyReply(text: string): null | ErrorCode` — `null` pour `OK` ; table des libellés connus du guide (capot, bac/carte, ruban) ; tout autre texte commençant par `ERR` ou `ERROR` → `"unknown"`.

Règles du déroulé :
- `planSteps`, mode `batch`, faces `both` : tous les rectos dans l'ordre, une étape `flip`, puis tous les versos dans l'ordre inverse (`reversed`) ou identique (`same`). Mode `perCard` : recto, `flip`, verso pour chaque carte ; pas d'étape `flip` entre le verso d'une carte et le recto de la suivante. Faces `front` ou `back` : aucune étape `flip`.
- Une face : `open` → requêtes `Rtp`, `Rfv`, `Rr`, `Rco;l` (seulement avant la première face du travail ; aucune réponse → `mute = true`) → `setup` (réponses non-OK consignées, jamais bloquantes) → `start` → chaque couche puis lecture d'une réponse → `end` → attente de fin de carte → `close`.
- Réponse d'erreur à `start`, à une couche ou à `end` : étape `failed`, état `error`, `close`, arrêt.
- Exception du transport (écriture, ouverture) : étape `failed`, erreur `{ code: "io" }`, arrêt.
- Fin de carte : attendre une réponse jusqu'à `CARD_DONE_MS`. En mode muet, attendre `MUTE_CARD_DELAY_MS` à la place.
- Si `Rr` renvoie un ruban qui n'est pas YMCKO : émettre un avertissement dans le snapshot (`printerInfo.ribbon`) sans bloquer ; l'interface décide (Task 9).

- [ ] **Step 1 : tests qui échouent** (transport factice scriptable : file de réponses, panne programmable ; `timeouts` réduits à quelques ms)

```js
test("planSteps batch both reversed", () => {
  assert.deepEqual(planSteps(["a","b","c"], { sides: "both", flipMode: "batch", backOrder: "reversed" }).map(s => s.type === "flip" ? "flip" : s.cardId + ":" + s.side),
    ["a:front","b:front","c:front","flip","c:back","b:back","a:back"]);
});
test("planSteps perCard", () => { /* ["a:front","flip","a:back","b:front","flip","b:back"] */ });
test("planSteps front only has no flip", () => {});
test("happy path: prints fronts, stops at flip, then backs, ends done", () => {});
test("bytes written for one face equal encodeFace output in order", () => {});
test("error reply on a panel stops the job, marks the step failed, keeps earlier cards done", () => {});
test("resume retries the failed step and does not reprint done steps", () => {});
test("transport throws mid-batch (unplugged): state error code io; resume works once the transport recovers", () => {});
test("mute printer: no reply at all → job still completes, snapshot.mute is true", () => {});
test("non-OK reply to a setup command does not stop the job", () => {});
test("cancel during a card lets that card finish, then state is cancelled", () => {});
test("getFace rejecting (bad image) → error code image", () => {});
test("classifyReply", () => { /* "OK" → null ; libellés du guide → codes ; "ERR FOO" → "unknown" */ });
```

- [ ] **Step 2 :** échec. **Step 3 :** implémenter. **Step 4 :** passe. Point d'étape.

---

### Task 5: Transports

**Files:**
- Create: `electron/printing/transport/index.cjs`, `transport/simulator.cjs`, `transport/usb-libusb.cjs`, `transport/usb-win.cjs`, `electron/printing/transport.test.cjs`
- Modify: `package.json` (dépendances `usb`, `koffi`)

**Interfaces — Produces:**
- `listPrinters({ includeVirtual: boolean }): Promise<{ printers: PrinterInfo[], usbAvailable: boolean, usbError: string | null }>` avec `PrinterInfo = { id: string, kind: "usb"|"virtual", label: string, vendorId?: number, productId?: number, serial?: string }`
- `openTransport(printerId: string, ctx: { log, virtualOutputDir: string, onVirtualCard: (rgba: Uint8Array) => void }): Transport` (interface de la Task 4)
- `describeUsb(): Promise<object[]>` — descripteurs pour le journal (fabricant, produit, classes d'interface, points de terminaison, identifiant IEEE-1284 si lisible)

Comportements :
- **Virtuel** (`id: "virtual"`) : `write` alimente un `StreamDecoder` ; à chaque carte décodée, appelle `onVirtualCard`. `read` répond `OK\0` à chaque commande reçue et à chaque couche, et aux requêtes : `Rtp` → `Virtual Badgy200`, `Rfv` → `0000`, `Rr` → `YMCKO`, `Rco;l` → `100`.
- **macOS / Linux** (`usb-libusb.cjs`, paquet `usb`) : périphériques dont `idVendor === 0x0f49` ; interface de classe 7 ; point de terminaison bloc sortant pour écrire (par blocs de 64 Kio, délai 30 s par bloc), bloc entrant pour lire s'il existe (sinon `read` renvoie toujours vide). `open` réclame l'interface, `close` la relâche. Aucune interface de classe 7 → erreur `USB_NOT_PRINTER_CLASS` avec les classes trouvées dans le message.
- **Windows** (`usb-win.cjs`, `koffi`) : énumérer `GUID_DEVINTERFACE_USBPRINT` `{28d78fad-5a12-11d1-ae5b-0000f803a8c2}` par SetupAPI (`SetupDiGetClassDevsW`, `SetupDiEnumDeviceInterfaces`, `SetupDiGetDeviceInterfaceDetailW`), garder les chemins contenant `vid_0f49` ; `CreateFileW` en lecture/écriture avec `FILE_FLAG_OVERLAPPED` ; `WriteFile` / `ReadFile` en E/S recouvrantes avec délai (`WaitForSingleObject`, puis `CancelIoEx`) pour qu'une lecture sans réponse ne bloque jamais. Appels longs via l'API asynchrone de koffi.
- `index.cjs` choisit le module selon `process.platform`, le charge sous `try` ; en cas d'échec, `usbAvailable: false` et `usbError` porte le message. L'imprimante virtuelle n'en dépend pas.

Ce qui est vérifiable ici : le transport virtuel, le chargement sans plantage, les fonctions pures. Le transport libusb n'est exercé que jusqu'à « liste vide sans erreur » sur ce Mac ; le transport Windows n'est exécuté que par la CI. Le dire tel quel dans le rapport de tâche.

- [ ] **Step 1 :** `npm install usb koffi` ; vérifier que `require("usb")` et `require("koffi")` réussissent sous Node **et** sous Electron (`npx electron -e` ou un script temporaire lancé par `npm start`). Si Electron exige une recompilation, le noter et régler `electron-builder` en conséquence dans la Task 7.

- [ ] **Step 2 : tests qui échouent**

```js
test("virtual transport: a full face round-trips to onVirtualCard", async () => {});
test("virtual transport answers queries", async () => { /* Rtp → "Virtual Badgy200" */ });
test("listPrinters with includeVirtual returns the virtual printer first... and never throws", async () => {});
test("listPrinters reports usbAvailable=false with a reason when the native module fails to load", async () => {
  /* injecter un chargeur qui lève ; attendre usbAvailable === false, usbError non vide, imprimante virtuelle toujours listée */
});
test("isEvolisDevicePath matches vid_0f49 case-insensitively", () => {
  assert.equal(isEvolisDevicePath("\\\\?\\USB#VID_0F49&PID_0A00#123#{28d78fad-5a12-11d1-ae5b-0000f803a8c2}"), true);
  assert.equal(isEvolisDevicePath("\\\\?\\usb#vid_04b8&pid_0005#x#{28d78fad-5a12-11d1-ae5b-0000f803a8c2}"), false);
});
test("on this platform, the real USB list call resolves to an array", async () => {});
test("PrintJob over the virtual transport prints a 2-card duplex batch end to end", async () => {});
```

- [ ] **Step 3 :** échec. **Step 4 :** implémenter les quatre fichiers. **Step 5 :** `npm test` → passe sur ce Mac.
- [ ] **Step 6 :** ajouter à `.github/workflows/build.yml`, dans les deux jobs, une étape `npm test` après l'installation, pour que le transport Windows soit au moins chargé et listé sur `windows-latest`. Point d'étape.

---

### Task 6: Journal de diagnostic

**Files:** Create `electron/printing/diagnostics.cjs`, `electron/printing/diagnostics.test.cjs`

**Interfaces — Produces:**
- `createSessionLog({ dir: string, appVersion: string, platform: string }): { log(event: string, data?: object): void, path: string, close(): void }`
- Un fichier `print-AAAAMMJJ-HHMMSS.log` par session, une ligne JSON par événement : `{ t, event, ...data }`.
- `summariseWrite(buf: Buffer): object` — pour une commande : son texte ; pour une couche : `{ panel, levels, bytes }` sans les données.
- `listSessionLogs(dir): Promise<string[]>` (plus récent d'abord) ; on ne garde que les 20 derniers fichiers.

- [ ] **Step 1 : tests qui échouent**

```js
test("summariseWrite never includes panel data", () => {
  const s = JSON.stringify(summariseWrite(panelCommand("y", 128, Buffer.alloc(576072, 0x55))));
  assert.ok(s.length < 200 && s.includes('"panel":"y"'));
});
test("log writes one JSON line per event with a timestamp", () => {});
test("only the 20 most recent logs are kept", () => {});
```

- [ ] **Step 2 :** échec. **Step 3 :** implémenter. **Step 4 :** brancher `summariseWrite` dans `PrintJob` (chaque écriture et chaque réponse brute sont consignées) et ajouter le test `job logs every write header and every raw reply, and no card label`. **Step 5 :** `npm test` → passe. Point d'étape.

---

### Task 7: IPC, preload, empaquetage

**Files:**
- Create: `electron/printing/ipc.cjs`, `electron/printing/ipc.test.cjs`
- Modify: `electron/main.cjs` (chargement par `requireElectronModule`, enregistrement), `electron/preload.cjs`, `src/electron-api.d.ts`, `src/types.ts`, `src/dev/mockElectronApi.ts`, `scripts/verify-electron-pack.cjs`, `package.json` (section `build` si nécessaire)

**Interfaces — Produces (côté rendu, `window.electronAPI`) :**
- `printerList(opts: { includeVirtual: boolean }): Promise<PrinterListResult>`
- `printerCreateJob(payload: { printerId: string, cards: Array<{ id: string }>, sides, flipMode, backOrder, encodeOptions: EncodeOptions }): Promise<{ jobId: string }>`
- `printerAddFace(payload: { jobId: string, cardId: string, side: "front"|"back", pngBytes: Uint8Array }): Promise<void>`
- `printerStart(jobId)`, `printerContinue(jobId)`, `printerResume(jobId)`, `printerCancel(jobId)`, `printerDiscard(jobId)` : `Promise<PrintJobSnapshot>`
- `printerOnJobChange(cb: (s: PrintJobSnapshot) => void): () => void` (désabonnement)
- `printerSaveDiagnostics(): Promise<string | null>` — boîte « Enregistrer sous » du dernier journal
- `printerOpenVirtualOutput(jobId): Promise<void>` — ouvre le dossier des PNG de l'imprimante virtuelle
- Types `PrinterInfo`, `PrinterListResult`, `EncodeOptions`, `PrintJobSnapshot`, `PrintStep` dans `src/types.ts`, alignés sur les Tasks 4-5.

Comportements de `ipc.cjs` :
- `registerPrintingIpc({ ipcMain, app, dialog, shell, nativeImage, getWindow })`. `isPrinting(): boolean` exporté pour la Task 10.
- `printerAddFace` : décoder le PNG avec `nativeImage`, redimensionner en 1016 × 648 (`quality: "best"`), garder le résultat en PNG en mémoire. Un PNG illisible ou vide → rejet avec `PrintImageError`. Tout rapport largeur/hauteur qui s'écarte de plus de 1 % de 1016/648 → rejet (jamais d'étirement silencieux).
- `getFace` fourni au `PrintJob` : redécoder le PNG gardé, convertir BGRA → RGBA.
- Un seul travail actif à la fois ; en créer un second pendant qu'un autre imprime → erreur `PRINT_BUSY`.
- Journal dans `path.join(app.getPath("logs"), "printing")`. Sortie virtuelle dans `path.join(app.getPath("userData"), "virtual-printer", jobId)`, un `carte-<rang>-<face>.png` par face.
- Remplacer aussi le chemin `~/Library/Logs` de `MAIN_CRASH_LOG` dans `main.cjs` par un chemin valable sous Windows (`os.homedir()` + dossier selon la plateforme, car `app.getPath` n'est pas disponible avant `ready`).

- [ ] **Step 1 : tests qui échouent** (`ipc.test.cjs`, fonctions pures extraites : `bgraToRgba`, `aspectOk(width, height)`)

```js
test("bgraToRgba swaps channels", () => {});
test("aspectOk accepts 3424x2160 and 1712x1080, rejects 1080x1080", () => {});
```

- [ ] **Step 2 :** implémenter `ipc.cjs`, l'enregistrer dans `main.cjs`, exposer dans `preload.cjs`, typer dans `electron-api.d.ts`.
- [ ] **Step 3 :** `mockElectronApi.ts` : une imprimante virtuelle simulée en mémoire (états `printing` → `awaitingFlip` → `done` sur minuterie, 400 ms par face) pour `npm run dev:web`.
- [ ] **Step 4 :** `scripts/verify-electron-pack.cjs` : ajouter `electron/printing/*.cjs` aux sources exigées, et vérifier dans le paquet la présence des binaires natifs de `usb` et `koffi` pour la plateforme construite (hors asar, dans `app.asar.unpacked`). Exclure du paquet les fichiers `*.test.cjs`.
- [ ] **Step 5 : vérification empaquetée macOS.** `npm run build -- --mac --arm64` puis lancer l'app construite ; dans la console du rendu, `await window.electronAPI.printerList({ includeVirtual: true })` doit renvoyer `usbAvailable: true` et l'imprimante virtuelle. Si `usbAvailable` est faux, corriger l'empaquetage (`asarUnpack`, `npmRebuild`) avant de continuer.
- [ ] **Step 6 :** `npm test`, `npm run lint`, `npx tsc -b`. Point d'étape.

---

### Task 8: Réglages d'impression et mire

**Files:** Create `src/lib/printSettings.ts`, `src/lib/testCard.ts`. Modify `src/pages/SettingsPage.tsx`, `src/locales/fr.json`, `src/locales/en.json`, `src/types.ts` (type `SettingsSection` s'il y vit).

**Interfaces — Produces:**
- `type PrintSettings = { rotation: "cw"|"ccw"; resinBlack: boolean; brightness: number; contrast: number; gamma: number; flipMode: "batch"|"perCard"; backOrder: "reversed"|"same"; virtualPrinter: boolean }`
- `DEFAULT_PRINT_SETTINGS` = `{ rotation: "cw", resinBlack: true, brightness: 0, contrast: 0, gamma: 1, flipMode: "batch", backOrder: "reversed", virtualPrinter: false }`
- `loadPrintSettings(): PrintSettings`, `savePrintSettings(s)`, `usePrintSettings(): [PrintSettings, (patch: Partial<PrintSettings>) => void]` — clé `localStorage` `cb-print-settings` ; valeurs hors bornes ou JSON abîmé → valeurs par défaut.
- `toEncodeOptions(s: PrintSettings): EncodeOptions`
- `renderTestCardPng(): Promise<Uint8Array>` — canvas 1016 × 648 : cadre d'un pixel sur le bord, second cadre à 3 mm (35 px), bandes cyan/magenta/jaune/rouge/vert/bleu/noir, dégradé de gris en 16 paliers, texte noir 6 pt et 10 pt, flèche « HAUT » indiquant le sens, mention « Collectif Badgé — carte de test ».

Section **Réglages › Imprimante** (composants `SettingsBlock`, `SettingsRow`, `Segmented`, `Switch`, `StatusPill` existants) :
- Bloc « Imprimante » : état (détectée / non détectée / USB indisponible + raison), modèle, n° de série, bouton Actualiser, mention « Expérimental ».
- Bloc « Carte de test » : bouton « Imprimer une carte de test » (ouvre le `PrintDialog` de la Task 9 avec la mire, recto seul).
- Bloc « Rendu » : noir net (résine) oui/non, luminosité, contraste, gamma (curseurs, bouton Réinitialiser), sens de l'image (`cw`/`ccw`).
- Bloc « Recto-verso » : mode (par lot / carte par carte), ordre des versos (inversé / identique).
- Bloc « Diagnostic » : « Enregistrer le journal de diagnostic », interrupteur « Imprimante virtuelle (test) ».

- [ ] **Step 1 :** écrire `printSettings.ts` et `testCard.ts`.
- [ ] **Step 2 :** ajouter la section et les textes FR/EN (`print.settings.*`).
- [ ] **Step 3 : vérification.** `npm run dev:web`, ouvrir Réglages › Imprimante dans le navigateur : chaque réglage survit à un rechargement ; un `localStorage` corrompu (`cb-print-settings = "{"`) retombe sur les valeurs par défaut ; thèmes clair et sombre ; fenêtre de 640 px sans débordement. `npx tsc -b`, `npm run lint`. Point d'étape.

---

### Task 9: Fenêtre d'impression et bouton

**Files:** Create `src/components/PrintDialog.tsx` (+ styles dans la feuille existante de l'éditeur ou un fichier `PrintDialog.css`, selon la convention en place). Modify `src/components/BadgeIllustrator.tsx`, `src/locales/fr.json`, `src/locales/en.json`.

**Interfaces:**
- Consumes: Task 7 (`window.electronAPI.printer*`), Task 8 (`usePrintSettings`, `toEncodeOptions`).
- Produces:
  - `<PrintDialog open onClose cards={Array<{ id: string }>} captureCard={(id: string) => Promise<{ front: Uint8Array, back: Uint8Array }>} defaultSides? />` — le composant ne connaît ni les personnes ni leurs noms ; il affiche des rangs.
  - Dans `BadgeIllustrator` : `capturePersonForPrint(personId): Promise<{ front, back }>` qui réutilise `activatePersonForBatch`, `waitForQrAfterPersonChange` et `captureBothSides("png")` puis convertit les data URL en octets ; restauration de la personne initiale à la fin (comme `handleExport`).

Parcours (composant `Dialog` existant) :
1. **Prêt** : imprimante (pastille + Actualiser), nombre de badges, choix des faces (`Segmented` : recto et verso / recto / verso), rappel « Chargez N cartes vierges ». Bouton Imprimer inactif sans imprimante. Si `usbAvailable` est faux : la raison, et un lien vers Réglages › Imprimante pour activer l'imprimante virtuelle.
2. **Préparation** : capture et envoi de chaque face (`printerAddFace`), « Préparation 5 / 12 ».
3. **Impression** : « Carte 5 sur 12 — recto », bouton Annuler (« s'arrêtera après la carte en cours »).
4. **Retournement** (`awaitingFlip`) : consigne illustrée par un schéma simple, bouton « Imprimer les versos » (ou « Imprimer le verso » en mode carte par carte).
5. **Erreur** : libellé lisible selon `error.code`, texte brut de l'imprimante en dessous, liste « sorties / restantes », boutons « Reprendre les cartes restantes », « Enregistrer le journal », « Fermer ».
6. **Terminé** : récapitulatif ; avec l'imprimante virtuelle, bouton « Voir les cartes imprimées » (`printerOpenVirtualOutput`).

Si `printerInfo.ribbon` est connu et n'est pas YMCKO : avertissement avant l'étape 3, avec « Imprimer quand même ».

- [ ] **Step 1 :** écrire `PrintDialog.tsx` et les textes `print.dialog.*`.
- [ ] **Step 2 :** ajouter « Imprimer… » au menu d'export de `BadgeIllustrator` (à côté des cinq formats, vers la ligne 2837), désactivé pendant un export.
- [ ] **Step 3 : vérification dans le navigateur** (`npm run dev:web`, API simulée) : lot de 3 personnes recto-verso → préparation, rectos, retournement, versos, terminé ; annulation ; erreur simulée puis reprise ; aucune imprimante ; 640 px ; clair et sombre.
- [ ] **Step 4 : vérification dans Electron** (`npm run dev`, imprimante virtuelle activée) : lot recto-verso réel de 3 personnes ; ouvrir le dossier de sortie et comparer chaque PNG au badge à l'écran (bon recto/verso, bonne personne, texte et QR code nets, rien de rogné) ; scanner un QR code de sortie avec `jsqr` ou un téléphone. Vérifier que l'ordre des versos suit le réglage. `npx tsc -b`, `npm run lint`. Point d'étape.

---

### Task 10: Fermeture de l'app

**Files:** Modify `electron/main.cjs`, `src/locales/*.json` si un texte passe par le rendu (sinon textes dans `main.cjs`, FR par défaut comme les boîtes existantes).

**Comportements :**
- `window-all-closed` : quitter sur toutes les plateformes, macOS compris.
- Événement `close` de la fenêtre pendant `isPrinting()` : `event.preventDefault()`, boîte « Une impression est en cours. Quitter après la carte en cours ? » ; sur confirmation, annuler le travail, attendre son arrêt, puis fermer.
- `render-process-gone` hors fermeture voulue : ne pas laisser l'app disparaître en silence. Consigner (déjà fait), afficher une boîte « Collectif Badgé a rencontré un problème » avec « Rouvrir » (recrée la fenêtre) et « Quitter ». Mettre à jour le commentaire qui expliquait l'ancien comportement.

- [ ] **Step 1 :** implémenter.
- [ ] **Step 2 : vérification** (`npm run dev` sur macOS) : fermer la fenêtre → le processus Electron se termine (`pgrep -f "Collectif Badg"` ne renvoie rien) ; fermer pendant une impression virtuelle → confirmation, la carte en cours se termine, puis l'app quitte ; tuer le rendu (`webContents.forcefullyCrashRenderer()` depuis un script temporaire) → la boîte apparaît, « Rouvrir » fonctionne. Point d'étape.

---

### Task 11: Vérification d'ensemble

- [ ] **Step 1 :** `npm test`, `npm run lint`, `npx tsc -b`, `npm run build:web` : tout passe.
- [ ] **Step 2 :** exports existants inchangés : exporter une même personne en PNG, PDF et `.bs` avant/après (ou comparer à `git stash`) ; tailles et contenu identiques.
- [ ] **Step 3 :** construction macOS empaquetée ; refaire dans l'app construite le parcours de la Task 9, étape 4, avec l'imprimante virtuelle ; vérifier `usbAvailable: true` ; fermer → plus aucun processus.
- [ ] **Step 4 :** `node scripts/verify-electron-pack.cjs sources` et `asar` passent.
- [ ] **Step 5 :** mettre à jour `README.md` (section impression : matériel, « rien d'autre à installer », mention Expérimental, marche à suivre pour le premier essai et l'envoi du journal) et `CHANGELOG.md` (entrée « Non publié »).
- [ ] **Step 6 :** rédiger pour Leonardo la liste de ce qui **n'a pas** pu être vérifié : impression réelle, transport USB macOS au-delà de la détection, transport Windows hors CI, couleurs, sens de l'image, ordre des versos. Avec la procédure d'essai : brancher, Réglages › Imprimante, carte de test, puis envoyer le journal.

## Hors plan

Alertes en direct (phase 2), backend SDK Evolis (plan B), rubans monochromes, Badgy100, publication.
