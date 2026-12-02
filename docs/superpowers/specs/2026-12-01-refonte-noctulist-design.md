# Refonte NoctuList de Collectif Badgé — design

Date : 2026-12-01. Approuvé par Leonardo dans la conversation (« Oui, lance »).

## Intention

Faire de Collectif Badgé une app officielle et soignée : même identité visuelle que
NoctuList PC Edition, sans les fonctions anciennes, cassées ou inutiles. L'éditeur de
badges garde son fonctionnement ; seul son habillage change.

## Objectifs

- Interface alignée sur NoctuList PC Edition : palette Sunset Mist (clair et sombre),
  police Nunito, rail latéral, blocs de réglages, fond topographique animé.
- NoctuList comme seule source de personnes.
- Listes plus propres, écran de connexion refait, réglages réduits à l'utile.

## Hors périmètre

- Réécrire l'éditeur de badges ou changer le rendu du badge imprimé.
- Changer le pipeline d'export (PNG, JPG, SVG, PDF, Badgy Studio).
- Toucher à l'authentification ou à la lecture NoctuList côté Electron.

## À éviter

- Un simple changement de couleurs sur l'ancienne mise en page.
- Toute mention restante de Google Sheets, Canva ou « Firebase » dans l'interface.
- Une régression du badge exporté.

## Approches considérées

1. **Repeindre l'existant** (changer les variables de couleur). Rapide, mais garde
   l'ancienne disposition et 4 300 lignes de CSS héritées. Écartée : ne refait pas
   l'interface.
2. **Reconstruire le shell et les pages, rhabiller l'éditeur** (retenue). Nouveau shell,
   nouvelles pages, nouveaux tokens ; l'éditeur garde sa structure et son CSS est
   rebranché sur les tokens. Le CSS du badge lui-même ne bouge pas.
3. **Tout réécrire, éditeur compris.** Écartée : l'éditeur (3 900 lignes) fonctionne et
   Leonardo le trouve bien.

## Design

### Structure

- Rail latéral repliable (220 px / 72 px) : logo, Personnes, Réglages ; en bas,
  l'organisation et le compte connectés.
- Barre du haut : titre de la page et pastille de synchronisation.
- Fond topographique animé (shader WebGL porté de `webform/topo.js` de NoctuList, réglages
  desktop), derrière le contenu, désactivable, figé si « réduire les animations ».

### Source des personnes

- NoctuList uniquement. Le mot « Firebase » n'apparaît plus dans l'interface.
- Premier lancement (pas d'organisation ou pas connecté) : écran d'accueil en deux étapes,
  1) scanner ou coller le code d'organisation, 2) se connecter avec Google.
- Ensuite : Réglages › Connexion (organisation, compte, état, se déconnecter, changer
  d'organisation).

### Synchronisation

- Les boutons « Actualiser depuis Firebase » sont supprimés.
- Chargement automatique au lancement et après connexion.
- Pastille d'état dans la barre du haut (« Synchronisé · il y a 2 min », « Synchronisation… »,
  erreur) ; un clic relance.

### Personnes

- Recherche, puis filtres en puces avec compteurs (Tous, Bénévoles, Invités permanents,
  Invités bénévoles, Invités temporaires). Les invités temporaires restent masqués de
  « Tous » par défaut ; leur puce les affiche.
- Lignes : case de sélection, photo de profil NoctuList (sinon initiale), nom, ligne
  secondaire (rôle, lieu), pastille de catégorie.
- Fiche détail : photo, nom, pastilles, champs utiles. Plus de « ligne N » ni de colonnes
  brutes de tableur.
- Barre de sélection : « N personnes sélectionnées · Créer N badges ».

### Réglages

Disposition NoctuList (liste de catégories à gauche, blocs à droite) :

- **Connexion** : organisation, compte, état.
- **Apparence** : thème (auto, clair, sombre), fond animé, langue (FR, EN).
- **À propos** : version, vérification des mises à jour.

### Éditeur

- Mêmes fonctions, même disposition, rhabillé avec les tokens NoctuList.
- Export Canva supprimé ; PNG, JPG, SVG, PDF, Badgy Studio conservés.
- Le badge garde ses polices Archivo et son rendu.

### Nettoyage

- Supprimer : Google Sheets (`electron/sheets.cjs`, `googleapis`, aide, onglets), Canva
  (`electron/canva.cjs`, modale, champs autofill, doc), partage réseau (serveur dans
  `electron/main.cjs`), mode web/API (`server/web-api.cjs`, scripts npm associés),
  fichiers temporaires à la racine (`test_main_temp*.cjs`, `tmp-bs-inspect/`).
- Retirer les textes FR/EN devenus orphelins.
- Réécrire le README.

## Choix de construction (appels de Claude)

- Tokens CSS repris de `webform/theme.css` de NoctuList (mêmes noms de rôles).
- Nunito embarquée via `@fontsource/nunito` (pas de CDN).
- Thème : préférence `auto | light | dark`, attribut `data-theme` sur `<html>`.
- `App.tsx` découpé en shell, pages et composants ; un seul fichier de tokens, un CSS par
  zone (shell/pages, éditeur).
- Icônes en SVG inline (pas de nouvelle dépendance).

## Laissé au constructeur

- Détails de micro-mise en page, textes exacts, états vides.
- Découpage précis des fichiers CSS.
