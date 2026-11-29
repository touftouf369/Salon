# Salon (appli de bureau)

Ta liste Salon, avec Netflix, Disney+, Prime Video et CANAL+ dans la même fenêtre.
Tu cliques sur **Lecture** dans Salon : l'onglet de la plateforme s'ouvre sur la page du titre,
dans l'appli, avec ton compte. Plus de renvoi vers Firefox.

## Accueil

Façon écran d'accueil de télé : salutation, grande heure et date ; grandes tuiles des plateformes
(survol ou ← → au clavier : la lueur du fond prend la couleur de la plateforme, son nom et ce que tu
as en cours s'affichent au-dessus ; clic ou Entrée : ouvre la plateforme dans son onglet). En haut,
la barre montre les mêmes tuiles en petit. Un petit trait lumineux sous une tuile : compte connecté ;
il prend la couleur de la plateforme quand son onglet est ouvert. Une plateforme décochée dans
« Mes abonnements » disparaît de l'accueil et de la barre.

Chaque tuile reprend les couleurs de la charte de la plateforme (Netflix : fond blanc #FFFFFF, nom en rouge #E50914 ;
Prime Video : bleu profond #0A4BF0 avec le logo officiel blanc, récupéré sur primevideo.com comme les icônes ; Disney+ : fond bleu pâle uniforme #EAF2FF, texte bleu marine ; CANAL+ : noir et blanc) et
affiche l'icône que le site de la plateforme fournit lui-même, comme un navigateur dans ses onglets :
Salon la récupère au démarrage avec la session de la plateforme et la garde 14 jours
(`%APPDATA%\Salon\icones.json`). Salon ne contient aucun logo.

## Windows : version prête à lancer

Le zip **Salon-Windows** contient le dossier `Salon` :

- `Salon.exe` : double-clic, Salon démarre. Rien d'autre à installer.
- `Installer Salon.bat` : copie Salon dans `%LOCALAPPDATA%\Programs\Salon`, ajoute les raccourcis
  Bureau et menu Démarrer, et l'entrée dans Paramètres > Applications installées (sans droits
  administrateur). Relancer une version plus récente met Salon à jour.
- `Signer Salon pour Netflix.bat` : signature castLabs EVS, voir plus bas.

Fabriquer ce dossier depuis le code (PowerShell 7 sur Linux/macOS, ou Windows) :

```bash
pwsh scripts/build-package.ps1 -ElectronDist <dossier electron castLabs win32-x64> -Output dist/Salon
```

## Depuis le code source

Sur Windows : double-clic sur `Installer Salon.bat` à la racine du projet (Node.js 20+ requis ;
le script propose de l'installer). Ailleurs, avec [Node.js](https://nodejs.org) 20 ou plus récent :

```bash
npm install
```

```bash
npm run setup
```

```bash
npm start
```

`npm run setup` installe **Electron castLabs**, la version d'Electron capable de lire les vidéos
protégées (le module Widevine utilisé par Chrome). Sans elle, les plateformes refusent la lecture.

Au premier lancement, l'appli télécharge le module de lecture protégée (quelques secondes).
**Comptes → Lecture protégée** doit afficher « Prête ».

## Connecter tes comptes

Clique sur **Comptes** en haut à droite, puis sur **Se connecter** pour chaque plateforme.
La page de connexion de la plateforme s'ouvre dans son onglet : tu te connectes comme dans ton
navigateur. Chaque plateforme a sa propre session, gardée entre deux lancements.
**Se déconnecter** efface la session de cette plateforme seulement.

Tes identifiants vont directement à la plateforme ; Salon ne les lit ni ne les enregistre.

## Recherche et fiches (gratuit, sans clé)

- **Titres, résumés, affiches, réalisateur, acteurs** : Wikipédia (français) et Wikidata.
- **Saisons et épisodes** : TVmaze (titres d'épisodes en anglais).
- **Où regarder** : Salon ouvre en arrière-plan la recherche de chaque plateforme où tu es
  connecté, avec ta session, et lit les titres trouvés (`availability.js`). Une plateforme non
  connectée est signalée « Non vérifié ».
- **Bandes-annonces** : fenêtre YouTube dans Salon, sans compte.

Ta liste est enregistrée sur ton ordinateur. Elle ne se synchronise pas avec l'artifact claude.ai.

## Continuer la lecture

La rangée se remplit de trois façons (`playback.js`) :

- **Ce que tu regardes dans Salon** : toutes les 10 s, Salon regarde si un épisode ou un film
  (vidéo de plus de 5 minutes) joue dans un onglet, et lit ce que le lecteur de la plateforme annonce
  au système (*Media Session* : titre, épisode, image), plus la position dans la vidéo.
- **Ce que tu as commencé ailleurs** (télé, téléphone) : au démarrage (au plus toutes les 30 min) et
  avec **Actualiser**, Salon ouvre en arrière-plan l'accueil de chaque plateforme connectée et lit sa
  rangée « Reprendre / Continuer à regarder ». Netflix avec plusieurs profils : choisis ton profil
  une fois dans l'onglet Netflix.
- **Ce que tu lances depuis Salon** (fiche, vignette).

Un titre qui n'est pas dans ta liste n'apparaît que dans « Continuer la lecture » ; sa fiche propose
**Ajouter à ma liste**. Un clic sur une vignette reprend la lecture sur la plateforme ; ✕ la retire ;
**Tous** affiche toute la rangée.

## Nouveautés (cloche à gauche de Comptes)

La cloche signale qu'une série que tu as regardée a une **nouvelle saison** ou un **nouvel épisode**
(utile quand les épisodes sortent chaque semaine). Le badge rouge compte les nouveautés non lues ;
un clic ouvre le menu (image, titre, message, date) ; un clic sur une nouveauté ouvre la fiche.

- **Source** : dates de sortie des épisodes sur TVmaze (passés et à venir).
- **Quand** : au démarrage (20 s après), toutes les 6 heures, et avec **Vérifier maintenant**.
- **Séries suivies** : celles que tu as regardées (épisodes vus, Continuer la lecture, Déjà vus).
- **Sans bruit** : à la première vérification d'une série, seule une saison sortie après la dernière
  que tu as finie est signalée ; ensuite, chaque épisode sorti depuis la vérification précédente.
- La fiche de la série affiche aussi « Prochain épisode : S2 É4 le 14 janvier » quand la date est connue.

La règle est dans `salon/news.js` (testée par `test/news.test.js`) ; les nouveautés sont gardées dans
`%APPDATA%\Salon\nouveautes.json` (40 au plus).

## Ma liste : filtres et tri

Sous « Ma liste » : **Tout / Films / Séries**, une plateforme, **Inclus dans mes abonnements**
(plateformes cochées dans « Mes abonnements ») et le tri (**Mon ordre**, ajout récent, titre A → Z,
année). Le compteur affiche « 3 sur 12 » quand un filtre est actif. Les flèches ◀ ▶ du mode Modifier
ne marchent qu'avec « Mon ordre » et sans filtre. Filtres et tri sont gardés.

## Prochaines sorties

Le calendrier des séries de ta liste : une carte par jour, d'hier à dans 60 jours, avec l'épisode,
l'heure (heure de ton PC) et « Saison N » ou « Nouvelle série » pour un début de saison. Une saison
mise en ligne d'un coup est regroupée (« S2 É1–8 (8 épisodes) »). Dates : TVmaze (catalogue mondial,
peut varier en France). Mis à jour au démarrage puis toutes les 3 h ; **Actualiser** force la
vérification. Un clic ouvre la fiche de la série.

### Dates en France

Pour chaque série de ta liste, Salon ouvre aussi sa page sur ta plateforme (fenêtre cachée, avec ta
session, donc le catalogue français) et lit les mentions comme « Nouvel épisode le vendredi »,
« Nouveaux épisodes tous les mardis », « Disponible le 4 décembre », « Nouvelle saison le 3 janvier ».
Sur Prime Video, les dates de sortie des épisodes déjà sortis donnent le rythme (un épisode tous les
7 jours → le suivant probablement une semaine après). Chaque date du calendrier porte un repère :
**France** (lue sur la plateforme), **France · probable** (déduite du rythme) ou **origine** (date de
première diffusion, TVmaze, peut varier en France). Une date France remplace la date d'origine.

La **cloche** les regroupe : en tête du menu, « À venir en France » (les 6 prochaines), et une
notification « Date en France » chaque fois qu'une nouvelle date est trouvée. « Vérifier maintenant »
relit aussi les pages des plateformes (sinon toutes les 12 h au plus).

Les plateformes n'affichent pas toujours de date ; leurs pages changent parfois : bouton « Un problème ? ».

## Démarrage avec Windows

Par défaut, Salon se lance à l'ouverture de ta session Windows, réduit dans la barre des tâches
(Comptes → Démarrage pour le désactiver) : il prépare aussitôt Dernière chance, le calendrier et les
nouveautés, si bien que tout est prêt quand tu l'ouvres. Lancé à la main, il commence aussi cette
lecture dès son ouverture. Le désinstalleur retire ce lancement automatique.

## Profil choisi automatiquement

Comptes → **Profil** : écris le nom de ton profil (ex. Alex). Salon passe tout seul l'écran
« Qui est-ce ? » de Netflix et « Qui regarde ? » de CANAL+, dans leurs onglets comme dans les lectures
en arrière-plan (Dernière chance). Sans nom réglé, les lectures CANAL+ en arrière-plan prennent le
premier profil (jamais Enfants).

## Dernière chance

Onglet **Dernière chance** (barre du haut, à côté de Ma liste) : ce qui quitte bientôt le catalogue
de tes plateformes en France, façon Netflix. Rangée « Dans ta liste », puis une rangée par
genre (départs les plus proches en tête, badge rouge « Plus que 3 jours ») (action, comédies, thrillers, drames, science-fiction, horreur, romance, animation et famille,
documentaires) ; filtres Films / Séries et par plateforme ; tuiles qui s'agrandissent au survol (résumé,
**Regarder**, **+ Ma liste**) ; flèches ‹ › au bord de chaque rangée (ou clavier, manette).

Source : JustWatch, rubrique « bientôt retiré » (gratuit, sans clé), mise à jour toutes les 6 h
(`%APPDATA%\Salon\derniere-chance.json`). JustWatch couvre Disney+ et Prime Video ; Netflix et CANAL+
n'y annoncent rien. Pour eux, si tu es connecté, Salon relève en arrière-plan les titres de leurs
pages (CANAL+ : accueil, Cinéma, Séries ; Netflix : accueil, Films, Séries), puis lit la date de fin de
chaque fiche : CANAL+ la donne dans les données de la fiche (`availabilityEndDate`) ; Netflix : Salon lit
d'abord la liste publique fr.flixboss.com/partant (une page, quelques secondes : titres, dates, genres,
résumés) ; si elle ne répond pas, il fait la recherche « Dernière chance » dans Netflix avec ta session
et lit « Disponible jusqu'au… » sur la fiche de chaque résultat. Salon fait cette lecture d'avance, en arrière-plan, dès son démarrage (et tout de suite après une mise à jour, ou si Netflix ou CANAL+ n'avaient rien donné) puis
chaque jour : quand tu ouvres l'onglet, tout est prêt. Sinon les titres s'ajoutent au fur et à mesure
(premiers titres en une minute environ) ; les dates lues sont gardées 7 jours (`%APPDATA%\\Salon\\fins-catalogue.json`). Replays d'émissions et sport exclus ; les
épisodes sont rangés sous leur série.

## Lecture : intro, générique, VO

Dans Comptes → **Lecture** (activés par défaut) :
- **Plein écran au lancement** d'un film ou d'un épisode, sur toutes les plateformes (pas pour les
  bandes-annonces des pages d'accueil ; Échap pour en sortir, Salon n'y revient pas pour cette vidéo).
- **Passer l'intro et le résumé** : Salon clique sur « Passer l'intro » / « Passer le récap » quand la
  plateforme les affiche (Netflix, Disney+, Prime Video ; jamais sur une pub).
- **Passer le générique de fin** : lance l'épisode suivant dès que la plateforme le propose.
- **Privilégier la VO, sous-titres en français** : Netflix, à chaque épisode (piste « [Original] » ;
  pas de sous-titres pour un titre français). Disney+ et Prime Video retiennent la langue choisie une
  fois dans leur lecteur.

## Mode canapé, clavier et manette

**Mode canapé** (bouton canapé dans la barre, **F11** ou **Start** sur la manette) : plein écran et page
Salon agrandie, pour un PC branché sur la télé ; le curseur se cache quand la souris ne bouge pas.
F11 ou le bouton en sortent.

Au clavier, les flèches passent d'un élément à l'autre (tuiles, recherche, cartes, boutons), Entrée
valide, Échap revient en arrière. Dans le champ de recherche, ← → déplacent le curseur et ↑ ↓ en sortent.

Manette (Xbox ou toute manette reconnue par Windows) :

| Bouton | Dans Ma liste | Dans l'onglet d'une plateforme |
| --- | --- | --- |
| Croix / stick gauche | se déplacer | ← → : recul / avance de 10 s |
| A | valider | lecture / pause |
| B | retour (ferme la fiche…) | revenir à Ma liste |
| Y | aller à la recherche | – |
| LB / RB | onglet précédent / suivant | onglet précédent / suivant |
| Start | mode canapé | mode canapé |

Les menus des plateformes elles-mêmes (Netflix, Disney+…) se pilotent toujours à la souris.

## Touches multimédia du clavier

Lecture/pause, piste suivante (avance de 10 s), piste précédente (recul de 10 s) et Stop pilotent
la vidéo de la plateforme qui a joué en dernier, même quand Salon n'est pas au premier plan.
Salon ne prend ces touches à Windows que pendant qu'une vidéo joue chez lui (et 30 min après la
pause) : le reste du temps, elles restent à Spotify ou à ton lecteur habituel.

## Mises à jour automatiques

Salon regarde au démarrage, puis toutes les heures et quand tu reviens sur Salon, le dossier `maj/` de son dépôt GitHub
(`salonMaj.depot` dans `package.json`, ici `touftouf369/salon`) : `manifest.json` (version, Electron,
empreinte SHA-256) et `salon-app.zip` (le dossier de l'appli). S'il y a plus récent, il le télécharge,
vérifie l'empreinte et affiche **Installer et redémarrer** : Salon se ferme, `outils\MettreAJour.ps1`
remplace le dossier de l'appli (`resources\app`) et relance Salon en quelques secondes (journal :
`%LOCALAPPDATA%\Salon-mise-a-jour.log` ; en cas de souci, l'ancienne version est remise).
Avec **Installer les mises à jour automatiquement** (Comptes → Mises à jour, activé par défaut), une
version téléchargée s'installe toute seule au lancement suivant de Salon, avant l'ouverture de la fenêtre
(jamais pendant une lecture, ni au lancement avec Windows).
Salon.exe et sa signature castLabs ne changent pas : **pas besoin de re-signer**. Seule une version qui
change Electron demande une réinstallation complète (bandeau **Télécharger**, puis signature, choix 2).

Dépôt privé : dans Comptes → Mises à jour, **Jeton d'accès GitHub** (jeton « fine-grained » en lecture
seule sur ce dépôt). Il est chiffré par Windows sur ton PC (`%APPDATA%\Salon\maj-jeton.bin`).

Publier une version : changer `version` dans `package.json`, `build-package.ps1`, puis
`build-update.ps1 -Package dist\Salon -ElectronVersion 45.2.1+wvcus -Output maj`, et pousser `maj/`
sur la branche `main`.

## Quoi regarder ce soir ?

Une rangée qui mélange des titres de ta liste inclus dans tes abonnements (pas encore commencés)
et les nouveautés de la semaine sur tes plateformes : nouvelle série, nouvelle saison, nouveaux
épisodes, d'après le programme des plateformes sur TVmaze (catalogue mondial : peut varier en France).
Les titres déjà dans ta liste, les autres plateformes et les émissions (infos, sport, talk-shows) sont
exclus. **Autres idées** propose une autre sélection ; un clic sur une nouveauté la cherche dans Salon.

## Pubs : son coupé

Pendant une pub Disney+ ou Prime Video (offres avec pub), Salon repère le badge « Pub » du lecteur et
coupe le son de l'onglet ; la pub défile normalement, le son revient à la fin. Un indicateur
« Pub … : son coupé » s'affiche dans la barre. Désactivable : **Comptes → Publicités**.

**Mini-lecteur** : si tu passes à autre chose pendant une pub (autre onglet de Salon, autre appli,
Salon réduit), l'onglet se détache dans une petite fenêtre au premier plan, en bas à droite. La pub
y défile réellement (elle reste affichée à l'écran). À la fin, l'onglet revient dans Salon et une
notification Windows te prévient ; **Agrandir** ou un clic sur l'onglet le ramène tout de suite.
Salon ne fait jamais croire à la plateforme que tu regardes une pub cachée. Désactivable dans
**Comptes → Publicités**.

## Signaler un problème

**Comptes → Un problème ? → Créer un rapport** écrit `Salon-rapport-AAAAMMJJ-HHMM.json` dans
Téléchargements : ce que Salon a lu en dernier sur chaque plateforme (page de recherche, rangée
« Reprendre », lecteur, test de connexion) et les dernières erreurs (`diag.js`). Adresses sans
paramètres, e-mails masqués ; jamais de cookies, d'identifiants ni de mots de passe. Il contient les
titres lus sur les pages des plateformes.

## Signature refaite automatiquement

Une mise à jour remet la signature d'origine. Si tu as déjà signé une fois, Salon relance au
démarrage l'assistant en mode automatique (`Signer.ps1 -Auto` : sans fenêtre ni question, avec le
compte EVS déjà connecté), puis affiche « Signature refaite » avec **Redémarrer Salon**. Si le compte
doit être reconnecté, le bandeau le dit (assistant, choix 2).

## Vitesse de la recherche

Titres, résumés et affiches arrivent en une requête Wikipédia. « Où regarder » utilise une fenêtre
cachée par plateforme, préparée dès que tu cliques dans la recherche et gardée ouverte 10 minutes :
chaque plateforme s'affiche dès qu'elle a répondu (environ 2 s), et une même recherche refaite dans
les 10 minutes est instantanée.

## Signature castLabs EVS (Netflix et Disney+)

Netflix (erreur `E100`) et Disney+ (erreur `83`) refusent de lire dans Salon tant que Salon n'est
pas signé. La signature est gratuite et se fait une fois, avec un compte castLabs EVS. Le même
guide est dans l'appli : **Comptes → Qu'est-ce que castLabs EVS et pourquoi signer ?**, ou
**En savoir plus** dans le bandeau qui apparaît quand une plateforme refuse la lecture.

### Pourquoi une signature ?

Les plateformes chiffrent leurs vidéos avec **Widevine**, le système de protection de Google.
Seuls les logiciels qui l'intègrent peuvent les lire : Chrome, Edge, Firefox… et Salon, construit
sur la version d'Electron publiée par castLabs. Sur Windows et macOS, Google exige en plus que le
logiciel soit **signé** (VMP, *Verified Media Path*) : la signature prouve qu'il n'a pas été modifié
pour enregistrer les vidéos déchiffrées. Electron castLabs est livré avec une signature de
**développement** ; Netflix et Disney+ exigent une signature de **production**.

### Qu'est-ce que castLabs EVS ?

castLabs est l'entreprise allemande qui publie Electron castLabs. **EVS** est son service en ligne
gratuit qui remplace la signature de développement par une signature de production. Il demande un
compte au nom de la personne qui signe : Salon ne peut pas le faire à ta place.

### Les étapes (Windows)

1. **Comptes → Signer maintenant**, ou double-clic sur `Signer Salon pour Netflix.bat` dans le
   dossier de Salon. L'assistant ferme Salon pendant la signature. Si Salon est installé, c'est
   toujours la copie installée (`%LOCALAPPDATA%\Programs\Salon`) qui est signée, même lancé depuis
   un autre dossier (ex. Téléchargements).
2. **Python** : l'outil de castLabs en a besoin ; l'assistant propose de l'installer (winget).
3. **Compte EVS** : sans compte, appuie sur Entrée si un mot de passe est demandé, puis choisis `1`
   dans le menu. L'outil (en anglais) demande e-mail, prénom, nom, organisation (mets `.`),
   **Account Name en un seul mot sans espace** (ex. `SalonMaison`), mot de passe (8 caractères ou plus,
   majuscule, minuscule, chiffre, symbole), puis le code reçu par e-mail. En cas d'échec, le menu
   propose : créer un compte, se reconnecter, saisir/renvoyer le code, mot de passe oublié.
4. **Signature puis vérification** (`castlabs_evs.vmp sign-pkg`, puis `verify-pkg`).
5. Salon se relance ; **Comptes → Signature** affiche « Faite ».

Ailleurs que sous Windows, les mêmes commandes à la main :

```bash
python -m pip install --upgrade castlabs-evs
```

```bash
python -m castlabs_evs.account signup
```

```bash
python -m castlabs_evs.vmp sign-pkg node_modules/electron/dist
```

### Ce que castLabs reçoit

Les infos du compte (e-mail, mot de passe…) et le programme Salon pour le signer. Ni tes comptes
de streaming, ni ce que tu regardes. Gratuit, sans carte bancaire.

### Quand la refaire ?

- Après chaque mise à jour de Salon (l'installation remet la signature de développement).
- De temps en temps : la signature a une durée de validité. Relancer l'assistant la renouvelle.

Salon compare `Salon.exe.sig` à l'empreinte de la signature d'origine (`outils/signature-dev.sha256`,
écrite à l'assemblage du paquet) pour afficher « À faire » ou « Faite ».

### En cas de problème

- **`Value at 'username' failed to satisfy constraint`** : l'Account Name contient une espace ;
  utilise un seul mot (ex. `SalonMaison`).
- **`Incorrect username or password`** : compte pas encore créé ou mauvais mot de passe ; menu `1`
  (créer), `2` (se reconnecter) ou `5` (mot de passe oublié).
- **Pas de code reçu** : courriers indésirables, puis menu `4` (renvoyer) et `3` (saisir).
- **« Python est introuvable »** : installe Python depuis python.org en cochant « Add python.exe to
  PATH » (le raccourci du Microsoft Store ne suffit pas).
- **L'erreur reste après la signature** : ferme complètement Salon et relance-le ; sinon, note le
  code d'erreur de la plateforme.

## Si une plateforme refuse la lecture

- **Comptes → Lecture protégée affiche « Absente »** : `npm run setup` n'a pas été lancé, ou a échoué.
- **Netflix `E100` / Disney+ `83`** : voir *Signature castLabs EVS* ci-dessus.
- **Prime Video `7132` (« navigateur non pris en charge »)** : Salon se présente comme Google
  Chrome depuis la version 1.3 (`preload-platform.js` et les en-têtes `Sec-CH-UA`). Si l'erreur
  revient, signale-la.
- **La qualité reste limitée** : hors de leurs applis officielles, les plateformes limitent
  souvent la résolution (720p ou 1080p selon les cas). Salon ne peut rien y faire.

## Tests

```bash
npm test
```

Teste l'aiguillage des liens, la détection des connexions, la lecture des pages de recherche
des plateformes et le classement films/séries. `node test/ui.mjs` teste les écrans dans Chromium (Playwright requis).
