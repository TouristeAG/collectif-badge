# Refonte NoctuList de Collectif Badgé — plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Donner à Collectif Badgé l'interface de NoctuList PC Edition et retirer Google Sheets, Canva, le partage réseau et le mode web.

**Architecture:** Le renderer est découpé en shell, pages et composants, stylés par des tokens CSS repris de NoctuList (`webform/theme.css`). NoctuList (Firebase côté Electron) devient la seule source ; le processus principal perd ses modules Sheets, Canva et serveur réseau. L'éditeur de badges garde sa structure : son CSS est extrait dans un fichier propre et rebranché sur les tokens.

**Tech Stack:** Electron 41, React 19, TypeScript 5.9, Vite 8, i18next, CSS natif, WebGL (fond topographique).

**Spec:** `docs/superpowers/specs/2026-12-01-refonte-noctulist-design.md`

## Global Constraints

- Palette Sunset Mist, valeurs copiées de `NoctuList PC Edition/webform/theme.css` (clair et sombre).
- Police d'interface : Nunito 400/600/700/800, fichiers TTF embarqués (pas de CDN). Le badge garde Archivo Black / Archivo Narrow.
- Thème : préférence `auto | light | dark` (clé `localStorage` `cb-theme`), attribut `data-theme="light|dark"` sur `<html>`.
- Aucune mention de Google Sheets, Canva ou « Firebase » dans les textes d'interface FR/EN.
- Le rendu du badge (classes du recto/verso, export) ne change pas.
- Pas de nouvelle dépendance npm.
- Pas de commit sans demande de Leonardo.

## Review Focus

- Organisation enregistrée mais session expirée : l'app revient à l'étape « Se connecter » sans perdre l'organisation.
- Chargement en erreur (réseau coupé) : la pastille passe en erreur, la liste précédente reste affichée, un clic relance.
- Personne sans photo ou photo introuvable : l'initiale s'affiche, aucune erreur visible.
- WebGL indisponible ou « réduire les animations » : le fond reste un dégradé statique, l'app fonctionne.
- Fenêtre étroite (640 px, largeur minimale) : rail replié, liste et fiche empilées, rien ne déborde.

Vérification : pas de framework de test dans ce dépôt. Chaque tâche se vérifie par
`npm run build:web` (tsc + vite), `npm run lint`, et un contrôle visuel dans le navigateur
avec l'API Electron simulée (`?mock=1` en dev).

---

## Structure des fichiers

Créés :

- `src/styles/tokens.css` — tokens NoctuList, polices, reset, contrôles de base (`button`, `.primary`, `input`, `select`, `textarea`, `label`).
- `src/styles/app.css` — shell, pages, composants.
- `src/styles/illustrator.css` — éditeur, fenêtre de l'éditeur, badge (extrait de `App.css`).
- `src/assets/fonts/nunito-{400,600,700,800}.ttf`, `OFL.txt`.
- `src/theme.ts` — `ThemePref`, `getThemePref()`, `setThemePref()`, `applyTheme()`, `useThemePref()`.
- `src/lib/people.ts` — `normalizePeopleResponse()`, `filterPeople()`, `countPeople()`, `personSubtitle()`.
- `src/lib/relativeTime.ts` — `formatRelativeTime(timestamp, now, lng)`.
- `src/hooks/useNoctuList.ts` — état de connexion, personnes, synchronisation.
- `src/hooks/useProfilePhoto.ts` — miniature de photo, chargement différé, cache mémoire.
- `src/components/` : `Icons.tsx`, `TopoBackground.tsx`, `AppShell.tsx`, `SyncPill.tsx`, `Avatar.tsx`, `SettingsKit.tsx`, `JoinCodeForm.tsx`, `IllustratorDialog.tsx`, `UpdateNotice.tsx`.
- `src/pages/` : `WelcomePage.tsx`, `PeoplePage.tsx`, `SettingsPage.tsx`.
- `src/dev/mockElectronApi.ts` — API simulée, chargée seulement en dev avec `?mock=1`.

Modifiés : `src/App.tsx`, `src/main.tsx`, `src/types.ts`, `src/electron-api.d.ts`, `src/components/BadgeIllustrator.tsx`, `src/locales/{fr,en}.json`, `electron/main.cjs`, `electron/preload.cjs`, `scripts/electron-after-pack.cjs`, `scripts/verify-electron-pack.cjs`, `package.json`, `index.html`, `README.md`, `CHANGELOG.md`.

Supprimés : `src/App.css`, `src/index.css`, `src/components/{CanvaSettingsModal,GoogleSheetsHelp,FirebaseBackendPanel}.tsx`, `src/canvaAutofillFields.ts`, `electron/{sheets,canva}.cjs`, `server/`, `docs/CANVA_BRAND_TEMPLATE.md`, `scripts/allow-firewall.sh`, `test_main_temp.cjs`, `test_main_temp2.cjs`, `tmp-bs-inspect/`, `src/assets/{hero.png,react.svg,vite.svg,badge-cover-reference.png}`, `public/icons.svg`.

---

### Task 1 : retirer Sheets, Canva, partage réseau, mode web

**Files:** `electron/main.cjs`, `electron/preload.cjs`, `src/electron-api.d.ts`, `src/types.ts`, `scripts/*.cjs`, `package.json`, fichiers supprimés ci-dessus.

**Interfaces — Produces:** `window.electronAPI` réduit à `firebaseGetStatus`, `firebaseSaveJoinConfig`, `firebaseClearConfig`, `firebaseSignIn`, `firebaseSignOut`, `firebaseLoadPeople`, `firebaseFetchProfilePhoto`, `updaterGetStatus`, `updaterCheckNow`, `updaterOpenUpdatePage`, `appQuit`, `saveBinaryFile`. `PersonRecord` perd `sheetColumns`. `PeopleBackend`, `SheetNames`, `SheetsLoadPayload` disparaissent.

- [ ] Supprimer les fichiers listés (`git rm` pour les fichiers suivis).
- [ ] `electron/main.cjs` : retirer les requires Sheets/Canva, le compte de service, le serveur de partage réseau et leurs canaux IPC ; `backgroundColor` selon `nativeTheme.shouldUseDarkColors` (`#0a1018` / `#f4f7fb`).
- [ ] `electron/preload.cjs`, `src/electron-api.d.ts`, `src/types.ts` : aligner sur l'interface ci-dessus.
- [ ] `scripts/electron-after-pack.cjs`, `scripts/verify-electron-pack.cjs` : retirer `sheets.cjs` et `canva.cjs` des listes.
- [ ] `package.json` : retirer `googleapis` et les scripts `dev:web:api`, `dev:webapp`, `serve:webapp` ; mettre à jour le lockfile.
- [ ] Vérifier : `node -e "require('./scripts/verify-electron-pack.cjs')"` n'est pas requis ; lancer `node scripts/verify-electron-pack.cjs sources` → succès.

### Task 2 : tokens, polices, thème, fond topographique

**Files:** `src/styles/tokens.css`, `src/assets/fonts/*`, `src/theme.ts`, `src/components/TopoBackground.tsx`, `src/main.tsx`, `index.html`.

**Interfaces — Produces:**
- Variables CSS : `--bg --surface --card --card-solid --container --container-high --field --on --muted --subtle --line --line-strong --primary --on-primary --primary-container --on-primary-container --secondary --on-secondary --secondary-container --on-secondary-container --tertiary-container --on-tertiary-container --error --error-container --on-error-container --success --success-container --on-success-container --warning-container --on-warning-container --focus --shadow --shadow-float --topo-0..3 --topo-opacity --radius(20px) --radius-md(16px) --radius-sm(12px) --radius-xs(8px) --radius-pill`.
- `type ThemePref = "auto" | "light" | "dark"` ; `useThemePref(): [ThemePref, (p: ThemePref) => void]` ; évènement `window` `cb-themechange` après chaque application.
- `<TopoBackground enabled={boolean} />` : canvas fixe plein écran, réglages desktop NoctuList (`bands 10`, `edgeThreshold 0.16`, `timeScale 0.008`, zoom `0.0026` à l'échelle 1), 12 images/s, pause quand la fenêtre est cachée, une image fixe si `prefers-reduced-motion`, se masque si WebGL échoue.

- [ ] Copier les TTF Nunito et `OFL.txt` depuis `NoctuList PC Edition/webform/fonts/`.
- [ ] Écrire `tokens.css`, `theme.ts`, `TopoBackground.tsx` ; brancher dans `main.tsx` (thème appliqué avant le premier rendu).

### Task 3 : éditeur rhabillé

**Files:** `src/styles/illustrator.css`, `src/components/BadgeIllustrator.tsx`.

**Interfaces — Consumes:** tokens de la Task 2 ; contrôles de base de `tokens.css` ; markup hôte de `IllustratorDialog.tsx` (classes `illustrator-modal-backdrop`, `illustrator-modal-window`, `illustrator-modal-header`, `illustrator-modal-header-actions`, `illustrator-modal-export-slot`, `modal-close-btn`, inchangées).

- [ ] Extraire de `App.css` toutes les règles de l'éditeur, de sa fenêtre, de l'éditeur photo et du badge vers `illustrator.css`.
- [ ] Remplacer les anciennes variables et les couleurs en dur de l'habillage par les tokens ; supprimer les surcharges `[data-theme="dark"]` devenues inutiles. Ne pas modifier les règles qui dessinent le badge.
- [ ] `BadgeIllustrator.tsx` : retirer le format d'export `canva`, `captureCanvaFieldPng`, les attributs `data-canva-field`, l'import `canvaAutofillFields` ; renommer `CANVA_*` (constantes de taille) sans changer les valeurs ; retirer les usages de `sheetColumns`.

### Task 4 : shell, pages, connexion

**Files:** `src/App.tsx`, `src/hooks/*`, `src/lib/*`, `src/components/*` (hors éditeur), `src/pages/*`, `src/styles/app.css`, `src/dev/mockElectronApi.ts`.

**Interfaces — Produces:**
- `useNoctuList()` → `{ status: FirebaseStatus | null, ready: boolean, busy: boolean, people: PersonRecord[], sync: { state: "idle" | "syncing" | "ok" | "error", lastSyncedAt: number | null, error: string }, error: string, saveJoinCode(raw), signIn(), signOut(), clearOrganisation(), refresh() }`.
- `type Page = "people" | "settings"`.
- `<IllustratorDialog people onClose />`.

- [ ] Hook et utilitaires, puis shell (rail, barre du haut, pastille), pages Accueil / Personnes / Réglages, dialogue de l'éditeur, bandeau de mise à jour.
- [ ] API simulée pour le contrôle visuel.

### Task 5 : textes, README, vérification

**Files:** `src/locales/{fr,en}.json`, `README.md`, `CHANGELOG.md`, `.github/PUBLISHING.md` (mentions).

- [ ] Réécrire les deux fichiers de textes : espaces de noms `meta, common, nav, sync, welcome, connection, people, detail, category, settings, update, illustrator, export, vcardDefaults, errors` ; mêmes clés en FR et EN.
- [ ] Vérifier : script qui compare les clés FR/EN et liste les clés utilisées dans `src/` absentes des fichiers → zéro écart.
- [ ] `grep -ri "sheets\|canva\|firebase" src/locales` → aucune occurrence dans les valeurs.
- [ ] `npm run build:web` et `npm run lint` → succès.
- [ ] Contrôle visuel clair/sombre : accueil, personnes, réglages, éditeur, largeur 640 px.
