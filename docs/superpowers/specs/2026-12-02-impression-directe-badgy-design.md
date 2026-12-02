# Impression directe sur Badgy200, sans logiciel Evolis — design

Date : 2026-12-02. Approuvé par Leonardo dans la conversation (« Oui, validé »).

## Intention

Leonardo veut concevoir **et imprimer** ses badges entièrement dans Collectif Badgé.
Aujourd'hui l'app exporte un fichier `.bs` qu'il faut ouvrir dans Badge Studio, lequel
dépend du pilote Evolis et de la Badgy Premium Suite. Ces logiciels se lancent au
démarrage de l'ordinateur, restent dans la barre de menus et, selon lui, « sont
horribles et marchent très mal ». Il n'en veut plus aucun sur ses machines.

Il n'a pas l'imprimante sous la main : tout doit être construit et vérifié sans
matériel, puis testé par lui « à l'occasion ».

## Objectifs

- Un bouton « Imprimer » dans Collectif Badgé qui sort les badges sur une Evolis
  Badgy200 branchée en USB, **sans aucun logiciel Evolis installé** (ni pilote, ni
  Premium Suite, ni Badge Studio, ni SDK).
- macOS (arm64 et x64) **et Windows** (les architectures déjà construites aujourd'hui).
- Recto et verso, une personne ou un lot, avec retournement manuel guidé (la Badgy200
  n'imprime qu'une face).
- Quand on ferme Collectif Badgé, plus rien ne tourne.
- Un premier essai réel exploitable même s'il échoue : l'app doit dire ce que
  l'imprimante a répondu.

## Hors périmètre (cette phase)

- Les alertes en direct (ruban presque vide, plus de cartes, capot ouvert) : phase 2,
  voulue par Leonardo, à concevoir après le premier essai réel. Cette phase se limite à
  afficher une erreur claire quand une impression échoue.
- Le backend « SDK Evolis » : seul l'emplacement pour le brancher est prévu (voir
  Approches), il n'est pas écrit.
- Encodage magnétique ou sans contact, imprimantes réseau, autres marques.
- La Badgy100 : le code ne la refuse pas, mais sa marge de 1,35 mm n'est pas gérée.
- Changer le rendu du badge ou les exports existants (PNG, JPG, SVG, PDF, `.bs`), qui
  restent tels quels.

## À éviter

- Tout ce qui ressemble à ce que Leonardo fuit : lancement au démarrage, icône de barre
  de menus, service ou processus qui survit à la fermeture, installeur de pilote,
  demande de droits administrateur.
- Embarquer du code ou des binaires Evolis.
- Une impression « à l'aveugle » : en cas d'échec, pas de message générique sans trace.
- Une régression des exports existants.

## Contraintes et faits établis

- App Electron 41 + React 19 + Vite. Le processus principal est en CommonJS
  (`electron/*.cjs`), le rendu en TypeScript. Pas de framework de test aujourd'hui.
- Le rendu des faces existe : `BadgeIllustrator.tsx` capture recto et verso en PNG
  1712 × 1080 (`EXPORT_CARD_WIDTH`, html-to-image) et sait parcourir un lot
  (`handleExport`). L'impression réutilise ce parcours.
- L'app est déjà construite pour macOS (DMG x64 et arm64, runtime durci avec
  `build/entitlements.mac.plist`) **et pour Windows** (NSIS) : cibles dans
  `package.json`, jobs `build-windows` dans `.github/workflows/build.yml` et
  `release.yml`. Rien n'indique si la version Windows a déjà été utilisée en vrai.
- Les versions publiées se propagent à toutes les copies installées par `version.json`
  sur `main`, avec un mécanisme de mise à jour obligatoire.
- Sur macOS, fermer la fenêtre ne quitte pas l'app (`window-all-closed` dans
  `electron/main.cjs`).
- Langage de l'imprimante (guide de programmation Evolis A5013 rév. E, et
  `Evolis.java` de QZ Tray, LGPL-2.1, utilisé comme référence d'algorithme, pas copié) :
  - commande = `ESC` + texte + paramètres séparés par `;` + `CR` ;
  - image toujours 648 × 1016 points à 300 dpi (la carte paysage tournée en portrait),
    envoyée ligne par ligne ;
  - couches Y, M, C : `Db;<y|m|c>;128;<données>`, valeurs 7 bits compactées bit à bit,
    poids fort d'abord, soit 576 072 octets par couche ; plus la valeur est haute, plus
    il y a d'encre (`valeur = (1 − canal) × 127`) ;
  - couches K (noir résine) et O (vernis) : `Db;<k|o>;2;<données>`, 1 bit par point,
    82 296 octets ;
  - séquence : `Pps;0`, `Pr;ymcko`, `Wcb;k;0`, `Ss`, `Sr`, `Db;y`, `Db;m`, `Db;c`,
    `Db;k`, `Db;o`, `Se` (`Se` imprime la dernière couche et éjecte la carte) ;
  - réponses : texte ASCII terminé par `0x00` (« OK », ou un message d'erreur) ;
  - requêtes utiles : `Rtp` (modèle), `Rsn` (n° de série), `Rfv` (firmware), `Rr`
    (type de ruban), `Rco;l` (cartes restantes sur le ruban), `Rlr;p` (carte).
- Identifiant USB du fabricant : `0x0f49`. L'identifiant produit de la Badgy200 est
  inconnu.
- Les fichiers de référence téléchargés pendant la recherche sont dans le dossier
  temporaire de la session (`scratchpad/src/`), hors dépôt, et peuvent disparaître au
  redémarrage : le plan doit les lire tôt et consigner dans le dépôt, avec ses propres
  mots, ce dont le code a besoin. Le guide Evolis est sous copyright et ne doit pas
  être ajouté au dépôt.

### Ce qui n'est pas vérifié (à lever au premier essai réel)

1. Que la Badgy200 accepte ce langage tel quel. Indices favorables : le SDK officiel la
   range avec les Zenius et Primacy et expose une commande générique. Aucune capture
   Badgy n'a été trouvée.
2. Que le firmware n'exige pas les commandes de session du pilote moderne (`Psmgr`,
   `Psid`) ni ne bloque sur la puce du ruban.
3. Que l'imprimante se présente comme un périphérique USB de classe imprimante (7), ce
   dont dépend le transport Windows.
4. Le sens de rotation de l'image et l'absence de marge.
5. Le rendu des couleurs sans le profil couleur Evolis.
6. L'ordre dans lequel les cartes retournées repassent.

## Approches considérées

1. **Parler nous-mêmes le langage Evolis** (retenue). Encodeur maison + transport USB
   maison. Aucun code Evolis, rien à installer, léger, testable hors matériel jusqu'au
   flux d'octets. Risques : points 1, 2 et 5 ci-dessus.
2. **Embarquer le SDK officiel (libevolis) via FFI.** Liste la Badgy200, gère couleurs et
   alertes. Écartée comme voie principale : c'est du logiciel Evolis (≈ 80 Mo de
   binaires fermés), la documentation se contredit sur le fonctionnement sans pilote,
   aucun droit de redistribution n'est publié alors que le dépôt est public, pas de
   Windows arm64. Gardée comme **plan B** si le point 1 ou 2 échoue.
3. **Passer par la file d'impression du système.** Écartée : sans pilote Evolis, ni
   macOS ni Windows ne savent convertir une page pour cette imprimante.

Leonardo a choisi « zéro logiciel Evolis » et a laissé le choix technique (« fais au
mieux ») ; le choix de l'approche 1 est donc celui de Claude.

## Conception

### Vue d'ensemble

```
Rendu (React)                         Processus principal (Electron)
─────────────                         ──────────────────────────────
BadgeIllustrator                      electron/printing/
  capture recto/verso (PNG)             encoder.cjs    image → couches → flux d'octets
  → réduit en 1016 × 648 RGBA           job.cjs        déroulé d'un travail, réponses
  → IPC printer:print                   transport/     usb-mac, usb-win, simulateur
PrintDialog (nouveau)                   diagnostics.cjs journal
  état imprimante, faces, retournement  ipc.cjs        canaux printer:*
Réglages › Imprimante (nouveau)
```

### Encodeur (pur, sans E/S)

Entrée : une image RGBA 1016 × 648 (paysage) et des options. Sortie : le flux d'octets
complet d'une face.

- Rotation vers 648 × 1016. Le sens (90° ou 270°) est une option, valeur par défaut
  celle de QZ Tray / dpavlin, modifiable dans les réglages (point 4).
- Fond transparent composé sur blanc.
- Y, M, C : `(1 − canal) × 127`, compactage 7 bits.
- K : par défaut, les points **noirs purs** (R, G, B ≤ seuil bas) partent en résine K
  et sont retirés de Y, M, C ; cela garde les textes et le QR code nets. Option pour
  désactiver (tout en YMC). *Choix de Claude.*
- O : vernis plein (tous les bits à 1). *Choix de Claude.*
- Réglage couleur logiciel avant conversion : luminosité, contraste, gamma, valeurs
  neutres par défaut. *Choix de Claude* — préféré aux commandes `Pc`/`Pl` de
  l'imprimante parce que vérifiable hors matériel.
- Pas de compression (`Dbc`) : l'USB la rend inutile.

### Travail d'impression

Une file de faces à imprimer. Pour chaque face : ouvrir, envoyer la séquence, lire les
réponses, fermer. Les règles :

- Avant le premier envoi, interroger `Rtp`, `Rfv`, `Rr`. Si l'imprimante ne répond pas,
  on tente quand même l'impression (certains firmwares ne répondent qu'en fin de
  séquence) et on le note au journal.
- Une réponse autre que « OK » arrête le travail et remonte le texte brut à
  l'interface, avec un libellé lisible quand il est connu (capot, bac, ruban).
- Progression et annulation : événement IPC par face ; l'annulation prend effet entre
  deux cartes, jamais au milieu d'une carte.
- L'état est tenu par carte et par face (à faire, sortie, en échec). En cas d'arrêt,
  l'interface dit quelles cartes sont sorties et propose **« Reprendre les cartes
  restantes »** : on ne réimprime jamais ce qui est déjà sorti, y compris pour les
  versos d'un lot dont les rectos sont faits. *Choix de Claude* — le premier essai réel
  s'arrêtera probablement en route, et tout réimprimer gaspillerait ruban et cartes.
- Ruban : YMCKO uniquement dans cette phase, couleur sur les deux faces (c'est ce que
  l'export `.bs` actuel configure). Un badge recto-verso consomme donc deux impressions
  de ruban. La réponse à `Rr` et à `Rco;l` est notée au journal ; si le ruban annoncé
  n'est pas YMCKO, on avertit avant d'imprimer. Verso en noir seul et rubans
  monochromes : plus tard. *Choix de Claude.*
- Les délais d'attente (écriture, réponse, fin d'impression d'une carte) sont des
  constantes regroupées, faciles à ajuster après l'essai réel.

### Transport USB

Une interface commune : `list()`, `open(id)`, `write(bytes)`, `read(timeoutMs)`,
`close()`. Détection par fabricant `0x0f49` ; l'identifiant produit n'est pas filtré.

- **macOS** : libusb via le paquet `usb` (binaires précompilés N-API). On réclame
  l'interface de classe imprimante, sortie en bloc pour écrire, entrée en bloc pour
  lire.
- **Windows** : pilote intégré `usbprint.sys`, sans rien installer. Énumération des
  interfaces `GUID_DEVINTERFACE_USBPRINT` par SetupAPI, puis `CreateFile` /
  `WriteFile` / `ReadFile`, appelés par FFI (`koffi`, binaires précompilés). libusb
  n'est pas utilisé sur Windows : il exigerait de remplacer le pilote (Zadig).
- **Simulateur** : un faux transport qui reçoit le flux, le décode et reconstruit un
  PNG par face. Sert aux tests automatiques et, en développement, d'« imprimante
  virtuelle » sélectionnable dans l'app.
- L'emplacement du plan B : un travail s'exécute contre un « backend » ; le backend
  maison est le seul écrit, mais rien dans l'interface ou l'IPC ne suppose qu'il est
  unique.

Les deux dépendances natives (`usb`, `koffi`) sont chargées à la demande et leur
absence ne doit jamais empêcher l'app de démarrer (même garde que les modules
Firebase dans `main.cjs`).

### Interface

Bouton **Imprimer** à côté des exports de l'éditeur, ouvrant une fenêtre :

```
┌ Imprimer ────────────────────────────────────────┐
│ Imprimante   ● Badgy200 détectée     [Actualiser] │
│ Badges       12 personnes                         │
│ Faces        (•) Recto et verso  ( ) Recto  ( ) Verso │
│                                                    │
│ Chargez 12 cartes vierges dans le bac.             │
│                              [Annuler] [Imprimer]  │
└────────────────────────────────────────────────────┘
        ↓ rectos : « Carte 5 sur 12 »
┌ Retournez les cartes ─────────────────────────────┐
│ Reprenez la pile sortie, retournez-la d'un bloc    │
│ et remettez-la dans le bac.                        │
│                       [Annuler] [Imprimer les versos] │
└────────────────────────────────────────────────────┘
        ↓ versos : « Carte 5 sur 12 » → Terminé
```

- Sans imprimante détectée : message « Branchez et allumez la Badgy200 », bouton
  Imprimer inactif.
- **Retournement** : deux modes, réglables. « Par lot » (défaut) : tous les rectos, on
  retourne la pile, puis les versos **dans l'ordre inverse**. « Carte par carte » :
  recto, retournement, verso, pour chaque personne. *Choix de Claude* ; l'ordre réel de
  la pile est le point 6, d'où le réglage.
- **Réglages › Imprimante** (nouvelle section, style SettingsKit existant) : imprimante
  détectée (modèle, série, firmware), carte de test (mire couleurs + cadre de bord),
  sens de rotation, noir résine oui/non, luminosité/contraste/gamma, mode de
  retournement et ordre des versos, **« Enregistrer le journal de diagnostic »**.
- Textes via i18next, dans les langues déjà présentes.

### Journal de diagnostic

Un fichier par session d'impression dans le dossier de logs de l'app : descripteurs USB
vus (fabricant, produit, classes d'interface, points de terminaison), chaque commande
envoyée (en-tête seulement, jamais les données d'image), chaque réponse brute, délais et
erreurs. Aucune donnée personnelle (ni noms, ni images). C'est ce fichier que Leonardo
transmettra après son essai.

### Fermeture

Sur macOS aussi, fermer la dernière fenêtre quitte l'app, sauf pendant une impression
en cours (confirmation demandée). Aucune inscription au démarrage, aucune icône de
barre de menus.

Cela revient sur un choix délibéré noté dans `main.cjs` (quitter à cet endroit faisait
passer un plantage du rendu pour une fermeture instantanée). Pour ne pas réintroduire
ce défaut : si le rendu plante (`render-process-gone`), l'app ne quitte pas en silence,
elle affiche un message et propose de rouvrir la fenêtre. Seule une fermeture voulue
par l'utilisateur quitte.

### Windows

La cible Windows et sa CI existent déjà ; rien à créer. Cette phase y ajoute seulement
ce que l'impression exige : le transport `usbprint.sys`, l'embarquement correct des
deux dépendances natives dans l'installeur (les vérifications d'asar de la CI doivent
continuer de passer), et un dossier de journal portable (le chemin actuel
`~/Library/Logs` est propre à macOS). Porter ou revalider le reste de l'app sous
Windows n'est pas dans cette phase. Les deux transports sont écrits maintenant, sans
attendre l'essai sur Mac. *Choix de Claude.*

Côté macOS, le runtime durci peut refuser de charger une bibliothèque native non
signée par la même équipe : le constructeur vérifie les entitlements nécessaires sur
une app empaquetée, pas seulement en développement.

### Diffusion

Cette phase ne publie rien : pas de changement de `version.json`, pas de release, donc
aucune copie installée ne reçoit un bouton d'impression non éprouvé. Leonardo teste
depuis une construction locale ou un artefact du workflow manuel « Build (manual
test) ». La publication se décidera après l'essai réel. Dans l'interface, l'impression
porte la mention « Expérimental » tant qu'elle n'a pas été validée sur une vraie
imprimante. L'imprimante virtuelle est disponible aussi dans l'app empaquetée, derrière
une option de Réglages › Imprimante, pour répéter le parcours sans matériel. *Choix de
Claude.*

## Vérification sans matériel

- Introduction d'un lanceur de tests (au choix du constructeur ; `node:test` suffit).
- Encodeur : tests sur tailles exactes des couches, compactage 7 bits, plan K, séquence
  de commandes ; aller-retour image → flux → simulateur → image identique à la
  quantification près.
- Travail : tests contre un transport factice (réponse OK, erreur, silence, annulation).
- Interface : parcours complet avec l'imprimante virtuelle dans l'app en développement,
  y compris un lot recto-verso.
- Windows : la CI doit produire l'installeur ; l'énumération USB Windows ne peut pas
  être exercée sans machine Windows ni imprimante, et le sera à l'essai réel.

**Critère de fin de cette phase** : tout ce qui précède passe, et l'app est prête pour
l'essai réel. « Ça imprime sur une vraie Badgy200 » n'est **pas** vérifiable dans cette
phase et ne doit pas être annoncé comme acquis.

## Laissé au constructeur

- Découpage exact des fichiers et noms des canaux IPC.
- Méthode de réduction 1712 × 1080 → 1016 × 648 (capture directe à la bonne taille ou
  réduction sur canvas), tant que le texte reste net.
- Seuil du noir pur, valeurs des délais d'attente.
- Choix du lanceur de tests.
- Forme de la mire de test.
