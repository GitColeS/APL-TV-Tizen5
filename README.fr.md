<div align="center">

<img src="docs/images/logo.png" width="112" alt="L'icône d'APL TV">

# APL TV

**Tes playlists, superbement lues. Sur ta TV, ton téléphone et ton ordinateur.**

La TV en direct avec un vrai guide, les films et les séries avec leurs images, un onglet entier pour le sport, et Reprendre qui te suit d'un écran à l'autre. Avec tes propres playlists M3U, comptes Xtream, portails Stalker, Plex, Jellyfin, Emby et addons Stremio.

**TV :** Samsung · LG · Android TV · Google TV · Fire TV<br>
**Téléphone et tablette :** iPhone · iPad · Android<br>
**Ordinateur :** Windows · Mac · Linux · Steam Deck · Web

Gratuit. Créé par **Knikt** (Gero Corp.), l'auteur d'[APL Launcher](https://github.com/Knikt/APL-Launcher). [aplsuite.com](https://aplsuite.com) · [contact@aplsuite.com](mailto:contact@aplsuite.com)

[![Latest version](https://img.shields.io/github/v/release/Knikt/APL-TV?label=version)](https://github.com/Knikt/APL-TV/releases/latest) [![r/APLSuite](https://img.shields.io/badge/reddit-r%2FAPLSuite-ff4500?logo=reddit&logoColor=white)](https://www.reddit.com/r/APLSuite/) [![License: PolyForm Strict 1.0.0](https://img.shields.io/badge/license-PolyForm%20Strict%201.0.0-555)](LICENSE)

![APL TV sur une TV et sur un iPhone](docs/images/devices.jpg)

[Obtenir APL TV](#obtenir-apl-tv) · [Nouveautés](#nouveautés) · [Fonctions](#fonctions) · [Sports](#sports) · [Captures](#captures-décran) · [Chaque écran](#chaque-écran) · [Installation](#installation) · [Compte et Supporter](#compte-et-supporter) · [Vie privée](#vie-privée-et-sécurité) · [English](README.md)

</div>

---

> **APL TV est seulement un lecteur.** Il ne contient aucune chaîne, aucune playlist et aucun fournisseur : tu ajoutes les tiens. Utilise-le uniquement avec des contenus que tu as le droit de regarder.

## Obtenir APL TV

Chaque fichier est sur la page [Releases](../../releases/latest), avec son SHA256, et sur [aplsuite.com/download](https://aplsuite.com/download). La partie [Installation](#installation) donne les étapes pour chaque écran.

| Ton écran | Le plus simple | Le fichier |
|---|---|---|
| **Samsung** (Tizen 6 ou plus récent) | [APL Launcher Setup](https://github.com/Knikt/APL-Launcher/releases/latest) sur un PC Windows : un interrupteur, et il garde APL TV à jour | [`apl-tv.wgt`](https://github.com/Knikt/APL-TV/releases/latest/download/apl-tv.wgt) |
| **Samsung de 2018 à 2020** (Tizen 4.0 à 5.5) | À la main, dans le mode développeur de l'écran (voir [Installation](#samsung-tizen)) | [`apl-tv-tizen4.wgt`](https://github.com/Knikt/APL-TV/releases/latest/download/apl-tv-tizen4.wgt) |
| **LG** (webOS) | Le mode développeur de LG, ou la Homebrew Channel sur une TV rootée | [`apl-tv-lg-webos.ipk`](https://github.com/Knikt/APL-TV/releases/latest/download/apl-tv-lg-webos.ipk) |
| **Android TV, Google TV, Fire TV** | Dans l'app Downloader, tape le code **9141513** | [`apl-tv-android.apk`](https://github.com/Knikt/APL-TV/releases/latest/download/apl-tv-android.apk) |
| **Téléphone et tablette Android** | Ouvre le `.apk` sur le téléphone (Google Play bientôt) | [`apl-tv-android.apk`](https://github.com/Knikt/APL-TV/releases/latest/download/apl-tv-android.apk) |
| **iPhone et iPad** | Le `.ipa`, installé avec Sideloadly ou AltStore (l'App Store en janvier) | [`apl-tv-ios.ipa`](https://github.com/Knikt/APL-TV/releases/latest/download/apl-tv-ios.ipa) |
| **Windows 10 et 11** | L'installateur | [`APL-TV-Setup.exe`](https://github.com/Knikt/APL-TV/releases/latest/download/APL-TV-Setup.exe), ou [`apl-tv-windows-x64.zip`](https://github.com/Knikt/APL-TV/releases/latest/download/apl-tv-windows-x64.zip) |
| **Mac** (puces Apple et Intel) | Le `.dmg` | [`apl-tv-macos-universal.dmg`](https://github.com/Knikt/APL-TV/releases/latest/download/apl-tv-macos-universal.dmg) |
| **Linux et Steam Deck** | Le Flatpak (Discover sur le Steam Deck), ou l'AppImage | [`apl-tv-linux-x86_64.flatpak`](https://github.com/Knikt/APL-TV/releases/latest/download/apl-tv-linux-x86_64.flatpak), [`apl-tv-linux-x86_64.AppImage`](https://github.com/Knikt/APL-TV/releases/latest/download/apl-tv-linux-x86_64.AppImage) |
| **Un navigateur web** | APL TV Web, rien à installer (sans enregistrements, pause du direct ni torrents) | [web.aplsuite.com](http://web.aplsuite.com) |

Ensuite, ajoute ta playlist : sur une TV, APL TV affiche un QR code et tu tapes ton lien sur ton téléphone ; sur un téléphone ou un ordinateur, tu le tapes ou le colles directement.

## Nouveautés

- **L'image de ce qui passe** : les cartes de Direct, la page derrière elles et Ce soir montrent l'image du programme lui-même. Le **Guide TV** en dit plus en haut : le logo de la chaîne, le genre, l'âge conseillé, l'épisode, la note et le résumé. Tu choisis combien de jours passés et à venir il garde.
- **La TV en direct et le guide à ta façon** : les chaînes sur une ligne, en liste avec les noms longs en entier, ou en mur de grandes images ; les catégories dans une colonne à gauche ; un seul onglet pour les deux si tu n'en utilises qu'un ; et les numéros de chaîne que tu peux enlever. Dans le guide, sa propre taille de texte, des lignes compactes, une colonne large pour les noms longs, ou pas de noms du tout, et les épisodes inédits ont leur étiquette.
- **Ton lecteur, tes boutons** : affiche, masque et déplace chaque bouton du lecteur, pour le direct et pour les films. APL TV peut aussi démarrer **là où tu t'es arrêté**, ou toujours sur un film ou une série de ton choix.
- **Le multi-écran, une petite par-dessus** : une chaîne ou un film en plein écran, et une petite image par-dessus dans le coin (ordinateurs, téléphones, tablettes, Android TV et navigateur). Les noms sur les vidéos peuvent être cachés. Sur un téléphone tenu debout, deux chaînes **l'une au-dessus de l'autre**.
- **Ton service debrid en bibliothèque** : connecte Real-Debrid, AllDebrid, Premiumize ou TorBox avec un code, retrouve ce que contient ton compte dans **Mon cloud**, et utilise plusieurs services qui prennent le relais l'un de l'autre.
- **Cartes qui s'ouvrent** : une affiche où tu restes s'ouvre en grande image, ou en bien plus grand si tu veux, et lance sa bande-annonce. Les films et les séries des portails, des addons et des serveurs démarrent plus vite.
- **Les podcasts** : des émissions en vidéo et en audio, la recherche, la vitesse et ta place dans chaque épisode, sans aucune playlist.
- **Ce qu'on en dit** : un appui à la fin d'un épisode dit ce que tu as ressenti, et tu lis ce que les autres ont écrit. **Ton année** : ce que tu as regardé, raconté en une minute, avec une carte à partager.
- **Deux thèmes en 3D**, Grand Cinéma et Station spatiale, et **Vue match** : le match en direct avec ses temps forts, ses compositions et ses statistiques à côté (les trois avec le Supporter).
- **Les films à venir** dans Films > Calendrier, avec **Me prévenir quand il est là**. Les **mots masqués**, et les **sous-titres au retour en arrière**.
- **Le Dolby Digital sur ordinateur** : Windows, Mac et Linux lisent ce son sans autre lecteur.
- **Le Vidéoclub** : un vidéoclub des années 90 en 3D, avec tes propres films et séries dans les rayons. Tu te promènes, tu prends un boîtier, tu le retournes, tu le portes au comptoir (ordinateurs, téléphones et navigateur ; un vidéoclub plus léger sur les TV).
- **Un nouveau calendrier de Sports** : le mois et le jour côte à côte, les adversaires de tes équipes, les résultats, les chaînes, et toute la saison d'une équipe en un appui.
- **La chaîne exacte d'un match**, sur sa carte, sans guide TV à toi. **Classements, buteurs et passeurs** sont à un appui dans Sports, et **Pays en premier** met les chaînes des pays que tu choisis en premier sur chaque match.
- **Téléchargements** : les films et les épisodes de ton propre serveur Jellyfin, Emby ou Plex, gardés sur ton téléphone, ta tablette ou ton ordinateur pour les regarder sans réseau, dans le dossier que tu choisis (une carte mémoire aussi sur Android).
- **Ton historique vient avec toi** : coche ce que tu as déjà vu sur Letterboxd, Netflix ou IMDb, et **envoie un lien à la TV** depuis ton téléphone.
- **Tes chaînes** : tes films et tes séries en chaînes de télé, avec toujours quelque chose en cours. Crée les tiennes avec les titres que tu choisis, un acteur, une saga, un genre, une seule série ou les thèmes de documentaires que tu aimes, ou prends-en une toute prête.
- **Tes propres fichiers** : les films et les séries d'un dossier ou d'une clé USB, avec leurs affiches, leurs épisodes et leurs sous-titres, dans un onglet à eux. Un dossier sur Windows, Mac, Linux et Android ; une clé USB aussi sur les TV Samsung et LG.
- **La Séance et le Passeport cinéma** : une salle de cinéma dans le noir, les lumières qui baissent, une ou deux bandes-annonces et un compte à rebours avant ton film, avec un billet ; des tampons, une carte du monde et une carte chaque mois pour tout ce que tu as vu.
- **Ensemble** : choisir un film en glissant le doigt sur vos téléphones, parler pendant le film, une liste pour la soirée.
- **Demande à APL TV** avec tes mots, **retrouve une scène** par une réplique dont tu te souviens, **apprends une langue** avec tes séries.
- **Le vrai Liquid Glass sur iPhone** (iOS 26) : la barre, la recherche et le retour sont le verre d'Apple lui-même.
- **Les soirs de match** : le Mode stade (les alertes de but attendent ton image, les lumières prennent les couleurs de ton équipe), les commentaires de la radio sur l'image, et Couch Cup, une ligue de pronostics entre amis.
- **Quitte l'app, garde la vidéo** : sur les téléphones et tablettes Android, ta chaîne, ton film ou ton épisode continue dans la petite fenêtre d'Android, avec ses sous-titres.
- **Plusieurs playlists, plus faciles à distinguer** : le nom de chacune est écrit avant ses catégories dans Direct, Films, Séries et le Guide.
- **Une meilleure lecture** : la qualité à côté du titre, des images d'aperçu quand tu te déplaces dans un film, des sauts de 10 à 30 secondes, un volume pour chaque chaîne, le Mode nuit, l'image plus nette.
- **Le catalan** ; **le portugais du Portugal** ; **le chinois simplifié et traditionnel** ; **l'arabe**, de droite à gauche partout ; des photos de profil ; des catégories propres à chaque profil ; une soixantaine de services de streaming en plus, trouvés dans tes playlists.
- **Sur tous les écrans** : les TV, l'iPhone, l'iPad, les téléphones et tablettes Android, Windows (il se met maintenant à jour tout seul), Mac, Linux, le Steam Deck et [APL TV Web](http://web.aplsuite.com), avec un compte APL TV facultatif qui garde tes profils, Reprendre et Ma liste d'un écran à l'autre, chiffrés d'abord sur ton écran.

Le détail de chaque nouvelle version est dans les [Releases](../../releases).

## Fonctions

La même app sur chaque écran : même look, mêmes fonctions, mêmes mises à jour.

### Regarder

- **La TV en direct.** La chaîne en cours passe derrière l'interface, avec son programme, le temps restant et la suite, et une image de ce qui passe sur chaque carte. Les catégories (Favoris, Récentes, tes groupes, puis celles du fournisseur, ta langue d'abord, et toutes par pays), les touches numériques, PRE-CH pour la chaîne précédente, CH LIST pour les catégories, une page Touches de la télécommande pour les touches de couleur, et les versions 4K / FHD / HD d'une chaîne sur une seule carte. Garde OK appuyé sur une chaîne pour l'ajouter à un groupe, choisir son guide, la renommer, la masquer, l'enregistrer ou l'ouvrir en multi-écran.
- **Mettre le direct en pause et revenir en arrière** (timeshift), jusqu'à une heure, puis ◀ ▶ 10 s et **Retour au direct**. Une seule connexion, donc ça marche avec les abonnements à un écran.
- **Le guide TV** en grille, depuis le guide XMLTV de ton fournisseur (ou celui de Xtream), avec des guides publics pour les chaînes qui n'en ont pas et **tes propres guides** ; il s'affiche tout de suite au démarrage et se met à jour en arrière-plan. Chercher dans le guide, les rappels, et les numéros d'épisode des séries.
- **Le replay du fournisseur (catch-up).** Les programmes passés ont une marque replay dans le guide : OK en lit un depuis son début ; le menu d'une chaîne a Reprendre au début, aussi pour un favori dont l'autre qualité a l'archive. Quand ton fournisseur refuse une adresse d'un replay, APL TV essaie les autres, puis les autres qualités de la chaîne. À la fin, le programme suivant est à un appui, ou démarre tout seul.
- **Le lecteur.** Menus Sous-titres et Audio, OpenSubtitles avec un décalage et Caler sur une réplique, les sous-titres faits pour ton fichier en premier, le style des sous-titres, deux sous-titres à la fois, l'avance précise, l'épisode précédent et suivant, une carte d'épisode suivant qui ne divulgâche rien, Passer l'intro (et les résumés et le générique, grâce à IntroDB), une mise en veille, la taille de l'image, la vitesse de lecture, Qu'est-ce qu'il a dit ?, un écran de pause, les infos du flux et la qualité. Les sous-titres sont retenus pour chaque titre, et une autre copie d'un film est essayée toute seule quand une ne marche pas. Le H.265 (HEVC) et l'AV1 quand ton écran les décode (Réglages › Lecture › Format vidéo met d'abord celui que tu préfères). Quand un film n'a pas le son dans ta langue mais qu'une autre version l'a, APL TV propose de passer dessus au même moment. Sur Android, le son Dolby Digital et Dolby Digital Plus passe par le décodeur d'APL TV sur les appareils qui n'en ont pas.
- **Un autre lecteur si tu préfères.** Réglages › Lecture › Lecteur : VLC, MX Player et d'autres sur Android, VLC ou mpv sur les ordinateurs, avec les épisodes suivants après celui que tu lances.
- **Le multi-écran** sur les TV et les ordinateurs : jusqu'à quatre chaînes, films ou épisodes à la fois, ou une grande image et une petite, avec des dispositions enregistrées et le son qui suit la case choisie. **L'image dans l'image** depuis la TV en direct et le guide. Une **chaîne de secours** : quand une chaîne coupe, la même chaîne d'une autre playlist prend le relais.
- **À côté du titre, ce qui passe vraiment** : 4K ou 1080p, HDR, le son et sa langue, comme le lecteur les lit. Des **images d'aperçu** quand tu te déplaces dans un film de ton serveur Jellyfin, Emby ou Plex. Le **volume de la chaîne** (une chaîne trop forte ou trop faible, réglée une fois pour toutes) et le **Mode nuit**, sur Android et les ordinateurs. L'**image plus nette** pour la SD et la HD sur les ordinateurs et dans le navigateur (Supporter).
- **Les téléchargements.** Les films et les épisodes de ton propre serveur Jellyfin, Emby ou Plex, gardés sur un téléphone, une tablette ou un ordinateur : ils se lisent sans réseau, et l'endroit où tu t'es arrêté repart ensuite vers le serveur.
- **Les enregistrements.** Une chaîne tout de suite, un programme du guide à son heure, toutes les diffusions d'un programme, ou un match de Sports, en MPEG-TS comme en HLS, sur une clé USB (TV) ou dans ton dossier Vidéos (ordinateur). Enregistrer est aussi dans le menu du lecteur, et une chaîne qui ne peut pas être enregistrée dit pourquoi.

### Trouver

- **L'accueil, façon Apple TV.** Un grand titre à la une, puis Reprendre, À suivre, Chaînes favorites avec ce qui passe, Ma liste, Top 10 du jour, Tendances, Parce que tu as regardé, Sélection pour toi, les rangées des plateformes (Netflix, Prime Video, Disney+, HBO Max et d'autres, comme chacune les a dans ton pays, chacune avec une page de tout son catalogue) et des rangées de genres dans un ordre différent chaque jour. Les affiches sont gardées sur l'écran et s'affichent tout de suite la fois suivante.
- **Ton accueil, à ta façon.** Tes propres collections avec une couverture, les rangées que tu choisis et ranges, un thème de fond, une couleur d'accent, le verre de transparent à opaque, des affiches en paysage.
- **Trouver quoi regarder.** Surprends-moi, trois pouces pour noter, des badges pour les nouveaux épisodes et la 4K, un calendrier des prochains épisodes de tes séries, et les versions IMAX, Dolby Vision et Atmos reconnues.
- **Les films et les séries.** Nouveautés, le Top 100, Ma liste, les genres et les catégories du fournisseur dans une seule liste, des filtres par qualité et par son, la note IMDb sur chaque affiche, et une fiche pour chaque titre : le résumé dans ta langue (TMDB), la distribution et une page par acteur, la saga, Titres similaires dans ton propre catalogue, bandes-annonces et bonus lus dans l'app, saisons et épisodes avec ceux que tu as vus cochés, et la carte des notes des épisodes. Les versions d'un même titre (langues, 4K, Dolby Vision) sont regroupées, et la meilleure se lance tout de suite : ton format, ta qualité et ta langue, puis la 4K quand ton écran l'affiche. Les titres, les logos et les affiches sont ceux de ton pays (France ou Canada, Espagne ou Amérique latine, Brésil ou Portugal), ou ceux d'origine, pour chaque profil.
- **Les Univers.** 45 sagas dans l'ordre chronologique ou l'ordre de sortie (Breaking Bad avec Better Call Saul et El Camino, l'univers cinématographique Marvel, Star Wars, Le Seigneur des anneaux...), avec Regarder dans l'ordre.
- **Importer ton historique.** Un export de Letterboxd, Netflix ou IMDb, lu sur ton propre écran, coche ce que tu as déjà vu. **Envoyer à la TV** : un lien TMDB, IMDb, Trakt ou Letterboxd partagé depuis ton téléphone ouvre sa page sur la TV.
- **Les films classiques**, les années 70, 80 et 90, les séries classiques, et 2 700 **films libres de droit** de l'Internet Archive et de Wikimedia Commons.
- **La recherche** dans les chaînes, les films, les séries et les programmes passés, avec des suggestions avant même que tu tapes, un clavier à l'écran, le clavier de ton écran ou ta voix avec Alexa.

### Tes sources

- **Playlists M3U et comptes Xtream.** Un lien, ou un fichier M3U : sur l'appareil, sur une clé USB, ou envoyé à la télé depuis ton téléphone. Un lien M3U qui est en fait un compte Xtream est lu comme Xtream, avec les affiches, les résumés et le guide. **Serveurs de secours** : quand le serveur de ton fournisseur ne répond pas, les autres adresses qu'il t'a données prennent le relais.
- **Chaque playlist a ses règles.** Tous les combien elle s'actualise, et ce qu'il faut en charger : la TV en direct, les films, les séries, ou seulement ce que tu utilises.
- **Portails Stalker (MAG / Ministra).** L'adresse du portail et une adresse MAC : les chaînes et les nouveautés en quelques secondes, le reste en arrière-plan. Les portails qui n'acceptent qu'un boîtier MAG se lisent par le helper d'APL TV.
- **Ton serveur multimédia.** Jellyfin et Emby (l'endroit où tu t'es arrêté se synchronise dans les deux sens, et Jellyfin se connecte avec Quick Connect) et Plex (un code sur plex.tv/link), chacun avec son propre onglet.
- **Les addons Stremio**, avec ou sans compte Stremio, dans les Versions de chaque titre, et l'addon YouTube de Stremio avec sa page Chaînes YouTube ; les **services debrid** (Real-Debrid, AllDebrid, Premiumize, TorBox) qui prennent le relais l'un de l'autre, avec **Mon cloud**, le contenu de ton compte en bibliothèque, et les liens magnet ; les **torrents** lus par le moteur d'APL TV, avec les sous-titres du fichier. Les filtres de flux écartent les copies cinéma, les tailles ou les mots que tu choisis.
- **Nuvio.** Connecte-toi à ton compte Nuvio (e-mail ou code) pour retrouver ses addons, sa bibliothèque et Reprendre, ajoute des dépôts de fournisseurs et active ceux que tu veux. Chaque fournisseur tourne à part, sans accès à tes playlists ni à tes comptes.
- **Ta playlist telle quelle, ou rangée.** Au premier démarrage, APL TV demande : trier les catégories, nettoyer les noms et regrouper les versions d'une chaîne, ou garder ta playlist exactement comme ton fournisseur l'a faite.

### Pour toute la maison

- **Les profils** avec Qui regarde ?, un code pour chacun si tu veux, les **profils enfants** (tous leurs réglages s'ouvrent avec le code d'un adulte, demandé partout ou seulement sur leurs profils), et le profil d'APL Launcher repris au démarrage. Chaque profil peut avoir une photo (un emoji ou une image à toi), sa propre playlist (son abonnement, ses favoris et ses catégories masquées), ses propres catégories et son propre accueil : Gérer les profils › un profil.
- **Tes favoris à l'abri.** Seules les vraies suppressions passent d'un écran à l'autre, et APL TV garde chaque jour une copie de tes favoris, de leur ordre, des catégories masquées et des groupes : Réglages › Playlists › Restaurer les favoris et les catégories masquées.
- **Masquer ce que tu ne veux pas voir.** Les catégories pour adultes sont masquées d'office. Masque des thèmes entiers (violence, horreur, gore… 20 en tout), des titres, des chaînes, des pays et des catégories, ou tout d'un coup pour n'afficher que ce que tu regardes.
- **Les âges conseillés à l'échelle de ton pays** (France -12 / -16, États-Unis PG-13 / R, Allemagne FSK 16…).
- **Trakt.** Relie ton compte avec un code : ta watchlist et Ma liste ne font plus qu'une, et ce que tu regardes va dans ton historique Trakt. APL TV utilise Trakt mais n'est ni approuvé ni certifié par Trakt.
- **Regarder ensemble.** Lance une soirée depuis le lecteur : tes amis tapent son code de 6 lettres et regardent le même titre à la même seconde, chacun depuis sa propre playlist. À suivre est la liste de la soirée : chacun ajoute un titre, et il démarre chez tout le monde.
- **Passer à un autre écran** (tout ce qu'il y a sur un écran, playlists comprises, repris par un nouveau avec un code de 10 lettres) et le **compte APL TV** (voir [Compte et Supporter](#compte-et-supporter)).

### Sur chaque écran

- **TV :** tout à la télécommande, avec le look d'APL Launcher, ses sons et ses polices. **Téléphone et tablette :** le toucher, les glissements, le Liquid Glass. **Ordinateur :** la souris, le clavier, les manettes et les commandes du Steam Deck.
- **Tout régler depuis ton téléphone.** Une TV affiche un QR code ; ton téléphone ouvre une page servie par la TV elle-même sur ton Wi-Fi, protégée par un code à usage unique et scellée avec une clé que seule ta TV connaît. Ton téléphone peut aussi modifier ta playlist : masquer et ranger les catégories, faire des groupes, ranger les favoris, renommer les chaînes.
- **La taille du texte**, de normale à très grande, **la protection des écrans OLED**, le **mode léger** pour les appareils avec 1 Go de mémoire, **Réduire les animations**.
- **Les rappels**, des alertes sur ton téléphone par ntfy, les réglages verrouillés par un code, et une session privée.
- **La voix avec Alexa.** La petite [skill APL TV](alexa-skill/) amène tes recherches et tes chaînes dans APL TV : « Alexa, demande à APL TV de mettre M6 ».
- **Les mises à jour automatiques.** Sur les TV et les ordinateurs, APL TV regarde ce dépôt toutes les 6 heures et se met à jour quand rien ne passe ; tes playlists et tes réglages restent. Les versions des stores sont mises à jour par leur store. Réglages › Mises à jour, avec un canal Stable ou Bêta.
- **Envoyer un rapport et les rapports de plantage**, jamais sans ton accord.
- Anglais, français, allemand, espagnol, italien, polonais, portugais (Brésil et Portugal), catalan, turc, arabe et chinois, simplifié et traditionnel (il suit la langue de ton écran).

## Sports

![Sports : un match en cours dans la bannière, puis les matchs en direct](docs/images/sports.jpg)

Un onglet entier pour le sport, dans le style d'Apple TV et d'Apple Sports : les scores en direct, tes équipes, et les chaînes de ta propre playlist qui montrent chaque match.

- **Tous les matchs, en direct.** Football, rugby, basket, handball, volley, football américain, hockey sur glace, boxe, catch (WWE, AEW) et MMA (PFL), plus de cent compétitions : la Ligue 1, la Premier League, la Liga, la Serie A, la Bundesliga et la Ligue des champions, le Tournoi des Six Nations et le Top 14, la NBA, tous les matchs de basket universitaire de première division et l'EuroLeague, la NFL, la NHL et bien d'autres. Les matchs en cours passent en premier et se mettent à jour tout seuls, et les scores ne touchent jamais les logos ni l'horloge.
- **Multiplex (Konferenz, RedZone).** Quand plusieurs matchs d'une ligue commencent en même temps, une carte les montre avec leurs chaînes et ouvre un multi-écran des matchs.
- **Tes équipes.** Choisis tes sports, tes compétitions, tes clubs et tes sélections. La bannière montre le match en cours de ton équipe ou son prochain match, avec une photo du stade, et Mes équipes réunit leurs résultats.
- **Où le regarder.** La page d'un match trouve les chaînes de ta playlist qui le montrent, dans le guide de ton fournisseur, dans les guides TV publics, dans le nom des chaînes événementielles ou dans une chaîne qui porte le nom d'une des équipes, ta langue d'abord. OK et ça démarre, ou Enregistrer ce match, ou l'ouvrir en multi-écran. Les diffuseurs officiels de ton pays sont affichés aussi, des semaines à l'avance.
- **La page d'un match.** Le score et les buteurs, puis Résumé, Statistiques, Compositions et Classement, et pour un match terminé le résumé vidéo officiel, lu dans l'app.
- **Résultats, Aujourd'hui, Demain, Prochainement et un calendrier** : le mois d'un coup d'œil avec les adversaires de tes équipes, les matchs du jour à côté, la saison d'une équipe en un appui. Masquer les scores quand tu regardes un match plus tard.

| | |
|---|---|
| ![Résultats](docs/images/sports-results.jpg) **Résultats :** tes équipes d'abord, puis chaque jour, compétition par compétition. | ![La page d'un match](docs/images/sports-match.jpg) **La page d'un match :** le score, le résumé vidéo, les statistiques, les compositions et le classement. |
| ![Calendrier](docs/images/sports-calendar.jpg) **Calendrier :** quand tes équipes jouent, le reste des matchs du jour et leur chaîne ; toute la saison d'une équipe en un appui. | ![Favoris](docs/images/sports-favorites.jpg) **Favoris :** sports, compétitions, clubs et sélections. |

## Captures d'écran

**Sur la TV**

| | |
|---|---|
| ![Accueil](docs/images/home-rows.jpg) **Accueil :** Reprendre, Chaînes favorites et d'autres rangées sous le titre à la une. | ![La fiche d'un titre](docs/images/title.jpg) **La fiche d'un titre :** logo, âge conseillé, IMDb, résumé, réalisateur et distribution, Titres similaires. |
| ![Séries](docs/images/series.jpg) **Séries :** saisons, épisodes avec leurs images et leurs résumés, la distribution. | ![Films](docs/images/movies.jpg) **Films :** les genres et tes catégories dans une seule liste, la note IMDb sur chaque affiche. |
| ![TV en direct](docs/images/live.jpg) **TV en direct :** la chaîne passe derrière, ce qui passe maintenant et ensuite. | ![Guide TV](docs/images/guide.jpg) **Guide TV :** une grille des prochaines heures, la chaîne derrière. |
| ![Lecteur](docs/images/player.jpg) **Le lecteur :** barre façon Apple TV, avance précise, heure de fin. | ![Sous-titres](docs/images/subtitles.jpg) **Sous-titres :** les pistes de la vidéo, OpenSubtitles, décalage et style. |
| ![Vidéoclub](docs/images/video-store.jpg) **Le Vidéoclub :** tes films et tes séries dans les rayons d'un vidéoclub des années 90, en 3D. | ![Passeport cinéma](docs/images/cinema-passport.jpg) **Le Passeport cinéma :** les pays, les décennies et les personnes de tout ce que tu as vu. |

**Sur l'iPhone :** la TV en direct, Films, la fiche d'un titre, le guide et Qui regarde ?

![APL TV sur l'iPhone](docs/images/iphone.jpg)

Les captures n'utilisent que du contenu de démonstration : des films libres de la Blender Foundation (CC BY) et des classiques du domaine public, avec des noms de chaînes et d'équipes inventés. APL TV lui-même ne contient rien à regarder.

## Chaque écran

**Les TV**

| | Samsung (Tizen 6 ou plus récent) | LG (webOS) | Android TV, Google TV, Fire TV |
|---|---|---|---|
| Paquet | [`apl-tv.wgt`](https://github.com/Knikt/APL-TV/releases/latest/download/apl-tv.wgt) | [`apl-tv-lg-webos.ipk`](https://github.com/Knikt/APL-TV/releases/latest/download/apl-tv-lg-webos.ipk) | [`apl-tv-android.apk`](https://github.com/Knikt/APL-TV/releases/latest/download/apl-tv-android.apk) |
| Root nécessaire | Non | Non | Non |
| Lecteur vidéo | AVPlay de Samsung | Le lecteur de LG | ExoPlayer |
| Son Dolby Digital | Celui de la TV | Celui de la TV | Celui de l'appareil, ou le décodeur d'APL TV |
| Autre lecteur | Non | Non | VLC, MX Player et d'autres |
| Multi-écran | Oui | Oui | Oui |
| Enregistrements | Sur une clé USB | Sur une clé USB | Sur une clé USB |
| Torrents | Le moteur d'APL TV, ou celui de l'app Stremio | Le moteur d'APL TV | Le moteur d'APL TV |
| Les films d'un portail réservés aux boîtiers MAG | Oui, par le helper d'APL TV | Oui, par le helper d'APL TV | Pas encore |
| Décalage du son (synchro AV) | Les réglages de son de la TV | Les réglages de son de la TV | Oui, dans APL TV |
| Top Shelf d'APL Launcher | Oui | Oui | Oui |
| Voix | L'Alexa de l'écran + la skill APL TV | La skill APL TV | La skill APL TV |
| Mises à jour | Toutes seules | Toutes seules (et par la Homebrew Channel) | Toutes seules |

Samsung de 2018 à 2020 (Tizen 4.0 à 5.5) : [`apl-tv-tizen4.wgt`](https://github.com/Knikt/APL-TV/releases/latest/download/apl-tv-tizen4.wgt), la même app sans l'assistant vocal de l'écran (Voice Interaction de Samsung arrive avec Tizen 6).

**Téléphones, tablettes et ordinateurs**

| | iPhone, iPad | Téléphone, tablette Android | Windows | Mac | Linux, Steam Deck |
|---|---|---|---|---|---|
| Paquet | [`apl-tv-ios.ipa`](https://github.com/Knikt/APL-TV/releases/latest/download/apl-tv-ios.ipa) (App Store en janvier) | [`apl-tv-android.apk`](https://github.com/Knikt/APL-TV/releases/latest/download/apl-tv-android.apk) (Google Play bientôt) | [`APL-TV-Setup.exe`](https://github.com/Knikt/APL-TV/releases/latest/download/APL-TV-Setup.exe) ou [`.zip`](https://github.com/Knikt/APL-TV/releases/latest/download/apl-tv-windows-x64.zip) | [`.dmg`](https://github.com/Knikt/APL-TV/releases/latest/download/apl-tv-macos-universal.dmg), puces Apple et Intel | [`.flatpak`](https://github.com/Knikt/APL-TV/releases/latest/download/apl-tv-linux-x86_64.flatpak) ou [`.AppImage`](https://github.com/Knikt/APL-TV/releases/latest/download/apl-tv-linux-x86_64.AppImage) |
| Commandes | Toucher | Toucher | Souris, clavier, manette | Souris, clavier, manette | Souris, clavier, manette, les commandes du Deck |
| Autre lecteur | Non | VLC, MX Player et d'autres | VLC ou mpv | VLC ou mpv | VLC ou mpv (pas dans le Flatpak) |
| Son Dolby Digital | Celui de l'appareil | Celui de l'appareil, ou le décodeur d'APL TV | Le décodeur d'APL TV | Le décodeur d'APL TV | Le décodeur d'APL TV |
| Torrents et debrid | Le `.ipa` seulement, pas la version App Store | Oui | Oui | Oui | Oui |
| Mises à jour | Le `.ipa` tout seul, la version App Store par l'App Store | Toutes seules | Toutes seules ; une nouvelle installation depuis les Releases quand sa partie installée change | Pareil | Pareil |

Sur les ordinateurs, le multi-écran et les enregistrements marchent comme sur une TV (les enregistrements vont dans ton dossier Vidéos, Films sur un Mac). [APL TV Web](http://web.aplsuite.com) marche dans n'importe quel navigateur, sans rien installer ; les enregistrements, la pause du direct, les torrents et la modification depuis ton téléphone demandent un APL TV installé. La version Mac est signée par Apple à partir de janvier : d'ici là, macOS te demande une fois de l'autoriser (Réglages Système › Confidentialité et sécurité › Ouvrir quand même).

Dis-nous dans une [issue](../../issues/new/choose) comment il marche chez toi : le formulaire demande ton écran, et chaque issue et pull request reçoit son étiquette. Les issues pour [Samsung](../../issues?q=is%3Aissue+label%3Asamsung), [LG](../../issues?q=is%3Aissue+label%3Alg-webos), [Android TV](../../issues?q=is%3Aissue+label%3Aandroid-tv), [iPhone et iPad](../../issues?q=is%3Aissue+label%3Aiphone-ipad), [téléphone Android](../../issues?q=is%3Aissue+label%3Aandroid-phone), [Windows](../../issues?q=is%3Aissue+label%3Awindows), [Mac](../../issues?q=is%3Aissue+label%3Amacos), [Linux](../../issues?q=is%3Aissue+label%3Alinux).

### Ça marche sur…

Ce que les gens nous ont dit de leurs propres écrans, dans les issues et sur Reddit. Parle-nous du tien.

| Écran | Système | Ce qui marche | Problèmes connus |
|---|---|---|---|
| Samsung Smart Monitor M8 | Tizen 9 | Tout (l'écran du développeur) | |
| Samsung QE65S90C | Tizen 7 | Playlists, films et séries ; noms des sous-titres des fichiers .mkv | |
| Samsung Q70C | Tizen 7 | Playlists, TV en direct | Avant que le helper puisse prendre un autre port, « helper indisponible » ([#22](../../issues/22)) |
| Samsung Freestyle+ (vidéoprojecteur) | Tizen | Installé et lancé | |
| Samsung QN90D | Tizen 8 | Installé avec Apps2Samsung, Xtream ajouté depuis le téléphone : tout marche | |
| Samsung S95B | Tizen 6.5 | Lancé, avec Vetro | |
| Samsung The Frame QN75LS03AAFXZC (2021) | Tizen 6 | Playlists, films | Un peu lent par moments |
| Samsung The Frame QE50LS03AAUXXN (2021) | Tizen 6 | Lancé | |
| Samsung Neo QLED (2021) | Tizen 6 | Lancé | |
| Samsung S90 (2026) | Tizen 10 | Installé et lancé | |
| LG OLED G5 | webOS 25 | Tout (l'écran du développeur) | |
| LG 43UR7500PSC | webOS 23 | Un gros portail Stalker : TV en direct, films et séries, par le helper d'APL TV pour ses films réservés aux MAG | |
| Fire TV Stick (3e génération), 1 Go | Fire OS 7 | TV en direct et films, avec le mode léger | |
| Fire TV Stick 4K Plus | Fire OS | TV en direct et films, le son MP2 par le décodeur d'APL TV | |
| KickPI KP1 | Android TV 14 | Un compte Xtream : TV en direct, films et séries | |
| Homatics Box R 4K+ | Android TV | Lancé, interface fluide | |
| iPhone | iOS | Tout, les fichiers .mkv et leurs sous-titres aussi (le téléphone du développeur) | |
| Samsung Galaxy S7 | Android 8 | Lancé, fluide | |
| Steam Deck | SteamOS | Tout, avec les commandes du Deck | |
| PC Windows 11 | Windows 11 | Tout | |

## Installation

### Samsung (Tizen)

**Pas de root.** APL TV est une app ordinaire : elle s'installe dans le mode développeur de l'écran. Un écran du commerce n'installe que les apps signées pour lui, il te faut donc un certificat Samsung pour ton écran (le Certificate Manager de Tizen Studio, ou Apps2Samsung).

- **Avec APL Launcher Setup (conseillé).** Dans [APL Launcher Setup](https://github.com/Knikt/APL-Launcher/releases/latest), page Installer, active **Installer aussi APL TV**. Setup télécharge la dernière version d'ici, vérifie son SHA256, la signe avec ton certificat et l'installe sur l'écran. Le relancer met APL TV à jour et garde tes playlists.
- **Avec Apps2Samsung.** APL TV est dans son catalogue.
- **Un Samsung de 2018 à 2020 (Tizen 4.0 à 5.5).** Le paquet pour Tizen 6 y est refusé : signe et installe [`apl-tv-tizen4.wgt`](https://github.com/Knikt/APL-TV/releases/latest/download/apl-tv-tizen4.wgt) à la main, comme ci-dessous. Il se met ensuite à jour tout seul, comme l'autre.
- **À la main, en mode développeur.** Active le mode développeur de l'écran (Apps, puis 1 2 3 4 5 sur la télécommande, Host PC IP = l'adresse de ce PC), puis signe à nouveau [`apl-tv.wgt`](https://github.com/Knikt/APL-TV/releases/latest/download/apl-tv.wgt) pour ton écran et installe-le, par exemple avec la ligne de commande de Tizen Studio :

```powershell
tizen package -t wgt -s <ton profil de signature> -- apl-tv.wgt
sdb connect <adresse de l'écran>
tizen install -n apl-tv.wgt -t <ton écran>
```

### LG (webOS)

**Pas de root.** APL TV s'installe comme toute app faite pour les TV LG, en mode développeur :

1. Sur la TV, installe **Developer Mode** depuis le LG Content Store et connecte-toi avec un [compte développeur LG](https://webostv.developer.lge.com) gratuit. Active **Dev Mode Status**, puis **Key Server**.
2. Sur ton PC, installe la ligne de commande webOS de LG ([Node.js](https://nodejs.org) nécessaire) : `npm install -g @webos-tools/cli`, ou utilise l'app de la communauté [webOS Dev Manager](https://github.com/webosbrew/dev-manager-desktop) à la place des commandes ci-dessous.
3. Ajoute la TV et récupère sa clé (la phrase secrète est affichée dans l'app Developer Mode), puis installe :

```powershell
ares-setup-device --add tv -i "host=<adresse de la TV>" -i "port=9922" -i "username=prisoner"
ares-novacom --device tv --getkey
ares-install --device tv apl-tv-lg-webos.ipk
```

Le mode développeur de LG dure un nombre d'heures limité : appuie de temps en temps sur **Extend Session Time** dans l'app Developer Mode, sinon LG désactive les apps installées (tes playlists restent). Sur une TV rootée, ajoute plutôt APL TV depuis la **Homebrew Channel** : chaque version contient `apl-tv.manifest.json` pour elle, et il n'y a pas de session à prolonger.

### Android TV, Google TV et Fire TV

**Pas de root.** Installe le `.apk` comme toute app venue d'ailleurs que le store :

- **Sur la TV, avec l'app Downloader :** tape le code **9141513**. Il donne toujours la dernière version (`https://github.com/Knikt/APL-TV/releases/latest/download/apl-tv-android.apk`). Android demande une fois d'autoriser les apps venant de Downloader.
- **Depuis un PC :** active les options pour les développeurs de la TV, puis `adb connect <adresse de la TV>` et `adb install apl-tv-android.apk`.

Un `.apk` plus récent s'installe par-dessus l'ancien et garde tes playlists. Chaque `.apk` d'APL TV est signé avec la même clé.

**Google Play Protect affiche « Application dangereuse bloquée » ?** Sur Google TV, les Android TV avec Google et les téléphones Android, Play Protect peut bloquer le `.apk` téléchargé depuis GitHub. C'est une fausse alerte : aucun des 65 antivirus de VirusTotal ne le signale. Pour l'installer, choisis **Plus d'informations**, puis **Installer quand même**. Fire TV n'a pas Play Protect et n'est pas concerné.

### Téléphone et tablette Android

Ouvre [apl-tv-android.apk](https://github.com/Knikt/APL-TV/releases/latest/download/apl-tv-android.apk) sur le téléphone et installe-le (Android demande une fois d'autoriser les apps venant de ton navigateur). C'est le même `.apk` que sur Android TV : sur un téléphone ou une tablette, il prend tout seul l'affichage tactile. Si Play Protect le bloque, voir juste au-dessus. Google Play arrive bientôt.

### iPhone et iPad

En attendant la version App Store (janvier), APL TV se présente comme un fichier `.ipa` que tu installes toi-même :

1. Télécharge [`apl-tv-ios.ipa`](https://github.com/Knikt/APL-TV/releases/latest/download/apl-tv-ios.ipa) sur un PC Windows ou un Mac.
2. Installe-le sur ton iPhone ou ton iPad avec [Sideloadly](https://sideloadly.io) ou [AltStore](https://altstore.io), connecté avec ton compte Apple.
3. Sur l'iPhone : Réglages › Général › VPN et gestion de l'appareil, fais confiance à ton compte Apple. Avec un compte Apple gratuit, iOS demande de le réinstaller au bout de 7 jours (Sideloadly et AltStore peuvent le faire pour toi).

Le `.ipa` a tout, torrents et services debrid compris, et se met à jour tout seul. La version App Store n'aura ni torrents ni services debrid, comme Apple l'exige, et sera mise à jour par l'App Store.

### Windows

Lance [`APL-TV-Setup.exe`](https://github.com/Knikt/APL-TV/releases/latest/download/APL-TV-Setup.exe) : APL TV arrive dans le menu Démarrer. Ou dézippe [`apl-tv-windows-x64.zip`](https://github.com/Knikt/APL-TV/releases/latest/download/apl-tv-windows-x64.zip) où tu veux et ouvre `APL TV.exe`. Windows 10 et 11, 64 bits.

### Mac

Ouvre [`apl-tv-macos-universal.dmg`](https://github.com/Knikt/APL-TV/releases/latest/download/apl-tv-macos-universal.dmg) et glisse APL TV dans Applications. Un seul fichier pour les puces Apple et Intel. Tant qu'il n'est pas signé par Apple (janvier), macOS le refuse la première fois : Réglages Système › Confidentialité et sécurité › **Ouvrir quand même**, une seule fois.

### Linux et Steam Deck

- **Flatpak (conseillé, et sur le Steam Deck) :** télécharge [`apl-tv-linux-x86_64.flatpak`](https://github.com/Knikt/APL-TV/releases/latest/download/apl-tv-linux-x86_64.flatpak) et ouvre-le avec Discover (le mode Bureau du Deck) ou GNOME Logiciels, ou lance `flatpak install --user apl-tv-linux-x86_64.flatpak`. Il prend tout seul son runtime sur Flathub. Pour l'ouvrir depuis le mode Jeu, ajoute APL TV à Steam comme jeu non Steam.
- **AppImage :** télécharge [`apl-tv-linux-x86_64.AppImage`](https://github.com/Knikt/APL-TV/releases/latest/download/apl-tv-linux-x86_64.AppImage), lance `chmod +x apl-tv-linux-x86_64.AppImage`, puis ouvre-le. Un [`.tar.gz`](https://github.com/Knikt/APL-TV/releases/latest/download/apl-tv-linux-x64.tar.gz) est là aussi.

### Depuis le code source

Copie `app/js/keys.example.js` en `app/js/keys.local.js` et mets-y ta clé TMDB, puis construis pour ton écran :

```powershell
.\tools\build.ps1 -TizenCli <chemin de tizen.bat> -Profile <ton profil de signature> -Install -Ip 192.168.1.50 -Launch   # Samsung
python tools/make-webos.py      # LG : dist/com.knikt.apltv_X.Y.Z_all.ipk (ligne de commande webOS de LG)
python tools/make-android.py    # Android : dist/apl-tv-vX.Y.Z-personal.apk (JDK 17+, Android SDK 35, Gradle 8.10)
cd desktop; npm install; npm start   # Windows, Mac, Linux (Electron)
```

`tools/check.py` lance les mêmes vérifications que GitHub Actions. Organisation : `app/` est l'app elle-même, la même sur chaque écran (une app web ES5) ; `app/js/core.js` distingue les écrans. `app/service/service.js` est son helper (la page du téléphone, les guides, les torrents, les fournisseurs sans CORS) : un service web Tizen sur Samsung, un service JS webOS sur LG (`webos/`), `Helper.java` dans l'app Android (`android/`) et Node.js sur les ordinateurs (`desktop/`). Les fichiers personnels ne sont jamais dans le dépôt : `app/js/keys.local.js`, les polices SF Pro, les sons de l'interface et les clés de signature.

## Ajouter ta playlist

**Sur une TV :** APL TV › Réglages › Playlists › Ajouter une playlist › **Depuis ton téléphone** : scanne le QR code avec ton téléphone (sur le même Wi-Fi), tape ou colle ton lien M3U (ou choisis un fichier), ton serveur Xtream, ton identifiant et ton mot de passe, ton portail Stalker et ton adresse MAC, ou ton serveur Jellyfin ou Emby, puis touche Envoyer à l'écran. **Sur un téléphone ou un ordinateur :** tape-la ou colle-la directement dans APL TV. Pour Plex, choisis **Ton serveur multimédia** › Plex et tape le code sur plex.tv/link. Tu peux ajouter plusieurs playlists.

Facultatif, mais conseillé sur une TV : ta propre [clé API TMDB](https://www.themoviedb.org/settings/api), gratuite (APL TV › Réglages › Clé TMDB). Sans elle, APL TV affiche quand même les affiches et les résumés grâce à son propre serveur de données.

## Compte et Supporter

**APL TV est gratuit, et tout ce qu'il fait aujourd'hui reste gratuit.** Aucun compte n'est nécessaire.

- **Un compte APL TV** sert seulement à synchroniser tes écrans et à activer le Supporter. Crée-le dans Réglages › Compte APL TV ou sur [aplsuite.com](https://aplsuite.com). Tes profils, Reprendre, l'historique, Ma liste, les favoris et les réglages sont chiffrés sur ton écran avant d'être envoyés : le serveur les garde mais ne peut pas les lire. Tes playlists, leurs mots de passe et tes clés (debrid, Plex, TMDB) n'y vont jamais : chaque écran garde les siens, et la même playlist sur deux écrans est reconnue par son adresse, donc un film arrêté sur la TV se retrouve sur le téléphone. Une TV se connecte quand tu scannes son QR code avec ton téléphone. Un code de secours, affiché une seule fois, garde tes données si tu oublies ton mot de passe.
- **Le Supporter** fait vivre APL TV, sur tous les écrans de ton compte, et ajoute les extras ci-dessous : **2,49 $ par mois** ou **14,99 $ par an**, ou **À vie pour 29,99 $**, une seule fois (plus la TVA de ton pays). Seulement sur [aplsuite.com/supporter](https://aplsuite.com/supporter) ; APL TV ne demande jamais de carte.

| Ce que le Supporter ajoute | |
|---|---|
| **Une soirée film** | La Séance (rideau, billet, lumières baissées), le Vidéoclub, l'Affiche de cinéma sur une vieille tablette |
| **Quoi regarder** | Tes chaînes, Choisir ensemble, Demande à APL TV avec tes mots |
| **Avec tes amis** | Parler pendant le film, les ligues Couch Cup (les rejoindre est gratuit) |
| **Les soirs de match** | Vue match, le Mode stade, les commentaires de la radio |
| **Dans le lecteur** | Retrouve la scène, Qui est-ce ?, Apprendre avec tes séries, Sous-titres sur ton téléphone, le calage auto des sous-titres, Image plus nette |
| **L'apparence** | Grand Cinéma et Station spatiale, deux thèmes en 3D, et la musique des séries sur leur fiche |
| **Pour la famille** | Les profils 4 à 6, les profils enfants, le Mode famille (temps par jour, heure du coucher, encore un épisode ?) |
| **Pour les cinéphiles** | Le Passeport cinéma, la carte des notes des épisodes |

APL TV ne vend ni chaînes, ni playlists, ni abonnements à des contenus.

## Par l'auteur d'APL Launcher

APL TV est fait par Knikt (Gero Corp.), qui fait aussi **[APL Launcher](https://github.com/Knikt/APL-Launcher)** : un écran d'accueil façon Apple TV pour Samsung, LG et Android TV, avec un Top Shelf en direct pour chaque app, un dock en verre, un Centre de contrôle par-dessus n'importe quelle app, des Réglages et des Sources façon Apple TV, et des profils pour la maison avec des Memoji.

Les deux sont faits pour aller ensemble : APL TV a le look du launcher, ses sons et ses polices ; sur l'écran d'accueil du launcher, le Top Shelf d'APL TV montre le film ou l'épisode que tu regardais et ta dernière chaîne ; le profil et le profil enfants d'APL Launcher ouvrent le profil APL TV correspondant ; et sur Samsung, APL Launcher Setup installe APL TV d'un seul interrupteur et le garde à jour.

## Questions

Pose ta question sur [r/APLSuite](https://www.reddit.com/r/APLSuite/), le subreddit d'APL TV et d'APL Launcher, ou dans une [issue](../../issues/new/choose). Pour tout ce qui est privé (presse, partenariats, licence), écris à [contact@aplsuite.com](mailto:contact@aplsuite.com).

**Quelles playlists marchent ?** Les liens M3U, les comptes Xtream, les portails Stalker (l'adresse du portail et une adresse MAC), ton propre serveur Jellyfin, Emby ou Plex, et les addons Stremio. Ajoutes-en autant que tu veux : quand il y en a plusieurs, chaque catégorie affiche le nom de sa playlist.

**Erreur 403 ou 404 au chargement d'une playlist ?** Le fournisseur a refusé la demande. Certains n'acceptent que les lecteurs qu'ils connaissent (VLC, IPTV Smarters…) : APL TV redemande alors tout seul sous ces noms et retient celui qui marche. Si tout est refusé, c'est le compte lui-même : expiré ou suspendu, déjà utilisé sur un autre écran, ou un VPN ou un pays que le fournisseur bloque. Le message affiche ce que le serveur a répondu. Pour un compte Xtream, donne seulement le serveur et son port.

**Je peux faire mes propres groupes de chaînes ?** Oui : garde OK appuyé sur une chaîne (un appui long sur un téléphone, un clic droit sur un ordinateur) › Ajouter à un groupe › Nouveau groupe. Tes groupes arrivent juste après les Favoris dans la TV en direct et le guide.

**Je peux choisir le guide TV ?** Pour chaque playlist, mets ta propre adresse XMLTV dans ses réglages. Pour une chaîne, garde OK appuyé dessus › Guide TV de cette chaîne.

**Je peux garder ma playlist exactement comme mon fournisseur l'a faite ?** Oui : réponds « Garder ma playlist telle quelle » au premier démarrage, ou désactive les trois choix dans Réglages › Lecture.

**Ma progression me suit de la TV au téléphone ?** Avec un compte APL TV, oui : connecte-toi sur les deux, avec la même playlist sur les deux. Sans compte, Passer à un autre écran copie tout une fois.

**D'où viennent les scores de Sports ?** Des tableaux de scores publics d'ESPN, de 365Scores pour ce qu'ESPN n'a pas, de TheSportsDB pour la boxe et le catch, de la LFP pour les chaînes de Ligue 1 et de Ligue 2, des photos de stades de Wikipédia, et les résumés vidéo des chaînes YouTube officielles. APL TV les affiche ; il ne diffuse rien lui-même.

**On me demande une nouvelle installation ?** Les portails Stalker, la pause du direct, la page du téléphone, les torrents et les résumés vidéo passent par le helper d'APL TV, qui ne change qu'avec une nouvelle installation : relance APL Launcher Setup (Samsung), installe le dernier `.ipk` (LG) ou `.apk` (Android) une fois, ou télécharge la nouvelle version depuis les Releases (ordinateurs). Le helper de Samsung et l'app Android peuvent maintenant aussi se mettre à jour tout seuls. Tout le reste se met à jour tout seul.

## Vie privée et sécurité

- Tes playlists et tes comptes restent sur ton écran, dans le stockage d'APL TV. Ils ne sont envoyés qu'à ton fournisseur, et jamais écrits dans les journaux. Avec un compte APL TV, tu peux choisir de les avoir aussi sur tes autres écrans (Synchroniser playlists et comptes, désactivé au départ) : ils sont alors chiffrés d'abord sur ton écran, et le serveur ne peut pas les lire. Les portails MAC restent toujours sur leur écran.
- APL TV parle à ton fournisseur ; à TMDB, au Cinemeta de Stremio et au serveur de données d'APL TV (sur Cloudflare) pour trouver les titres ; aux fichiers publics d'IMDb pour les notes ; aux sources des guides ; à OpenSubtitles par l'add-on public de Stremio quand tu cherches des sous-titres ; à IntroDB pour Passer l'intro ; à ton propre serveur Jellyfin, Emby ou Plex ; pour Sports à ESPN, 365Scores, TheSportsDB, la LFP et Wikipédia ; à YouTube pour les bandes-annonces et les résumés vidéo ; et à GitHub toutes les 6 heures pour chercher une mise à jour (Réglages › Mises à jour la désactive). Pour les avis, seul le titre est envoyé, à Trakt, Bluesky, Mastodon et TMDB, et ta réaction va au serveur d'APL TV sans ton nom ni ton compte (les Réglages les désactivent). Seulement si tu t'en sers : les podcasts (l'annuaire fyyd.de pour une recherche, puis le serveur de l'émission), Trakt, Stremio et tes addons, Nuvio et les fournisseurs que tu actives, ton service debrid, l'Internet Archive et Wikimedia Commons, ntfy.sh, le canal privé de la skill Alexa, le serveur de comptes d'APL TV, et son relais de plantages quand tu envoies un rapport.
- **Le compte APL TV** est chiffré de bout en bout : ton mot de passe ne quitte jamais ton écran, et ce qui est synchronisé y est chiffré avec une clé que le serveur ne voit jamais. Regarder ensemble garde le titre d'une soirée, l'endroit où elle en est et les prénoms sur le même serveur pendant 12 heures, sans compte nécessaire.
- Le helper de la TV ne répond qu'à APL TV lui-même, et aux pages du téléphone tant que leur code est affiché ; ce que le téléphone et la TV se disent sur le Wi-Fi est scellé. Les sites ouverts dans le navigateur de la TV sont refusés.
- Rapports de plantage : après un arrêt inattendu, APL TV demande avant d'envoyer quoi que ce soit. Un rapport contient les dernières lignes du journal d'APL TV, le modèle de l'écran et la version de l'app, jamais un mot de passe ni l'adresse d'un fournisseur, et va dans un dépôt GitHub privé que seul le développeur lit.
- Aucune statistique, aucune pub.

## Soutenir APL TV

APL TV est gratuit et fait par une seule personne, sur mon temps libre. La meilleure façon d'aider, c'est le [Supporter](https://aplsuite.com/supporter), qui ajoute aussi quelques extras. Mettre une étoile à ce dépôt aide aussi. Jamais obligatoire : tout reste gratuit.

[![Devenir Supporter](https://img.shields.io/badge/APL%20TV-Devenir%20Supporter-e50914)](https://aplsuite.com/supporter)

## Crédits

APL TV est fait par **Knikt** (Gero Corp.)

- Données et images des films et des séries : [TMDB](https://www.themoviedb.org). Ce produit utilise l'API TMDB mais n'est ni approuvé ni certifié par TMDB.
- Notes IMDb par le Cinemeta de Stremio et les [fichiers d'IMDb](https://developer.imdb.com/non-commercial-datasets/) (usage personnel et non commercial) ; sous-titres d'[OpenSubtitles](https://www.opensubtitles.org) par l'add-on OpenSubtitles de Stremio ; moments de l'intro et du générique par IntroDB.
- Guides TV : le XMLTV de ton fournisseur, [epg.pw](https://epg.pw) et [iptv-epg.org](https://iptv-epg.org).
- Sports : scores, photos de matchs et diffuseurs par ESPN, les autres sports par 365Scores, la boxe et le catch par [TheSportsDB](https://www.thesportsdb.com), les chaînes de Ligue 1 et de Ligue 2 par la LFP, photos de stades de Wikipédia (Wikimedia Commons, licences libres), résumés vidéo sur YouTube depuis les chaînes officielles.
- L'allemand par @heeeedi, l'italien par @beLikeJo, le chinois simplifié par @simle1986 et @weaponj, et merci pour chaque traduction et pull request reçue.
- Sur Android, la vidéo est lue par [AndroidX Media3 / ExoPlayer, avec sa session média](https://github.com/androidx/media) (Apache License 2.0). Les icônes des sports sont les [Material Symbols](https://github.com/google/material-design-icons) de Google (Apache 2.0). L'image plus nette suit [AMD FidelityFX Super Resolution 1](https://github.com/GPUOpen-Effects/FidelityFX-FSR) (MIT). Sur les ordinateurs, [Electron](https://www.electronjs.org) (MIT), [hls.js](https://github.com/video-dev/hls.js) (Apache License 2.0) et [mpegts.js](https://github.com/xqq/mpegts.js) (Apache License 2.0). Sur iPhone et iPad, [Node.js for Mobile](https://github.com/nodejs-mobile/nodejs-mobile) (MIT).
- Le look, les sons et les polices viennent d'APL Launcher. Sans SF Pro, la police [Inter](https://github.com/rsms/inter) Display (SIL Open Font License 1.1). Les caractères imprimés du passeport cinéma : [Cormorant](https://github.com/CatharsisFonts/Cormorant) et [Barlow](https://github.com/jpt/barlow), toutes deux sous SIL Open Font License 1.1.
- Le vidéoclub est construit et éclairé dans [Blender](https://www.blender.org) par les scripts de `tools/store3d/`, avec des modèles de [Poly Haven](https://polyhaven.com) et des matières d'[ambientCG](https://ambientcg.com), tous en CC0 (la liste est dans `app/3d/CREDITS.txt`).
- Le thème Grand Cinéma est lui aussi construit et éclairé dans Blender (`tools/looks/`), avec un modèle et des matières de Poly Haven (CC0, `app/looks/CREDITS.txt`). La Station spatiale est faite de la même façon, sans rien prendre ailleurs. Leurs lettres : [Limelight](https://fonts.google.com/specimen/Limelight) et [Bebas Neue](https://github.com/dharmatype/Bebas-Neue), [Michroma](https://fonts.google.com/specimen/Michroma) et [Archivo](https://fonts.google.com/specimen/Archivo), toutes sous SIL Open Font License 1.1.

APL TV n'est lié ni à Apple, ni à Samsung, LG, Google, Amazon, Microsoft, Valve, Dolby, TMDB, IMDb, OpenSubtitles, Stremio, Nuvio, Trakt, ESPN, 365Scores, TheSportsDB, la LFP, YouTube, aucune ligue ni aucun club, ni aucun fournisseur IPTV. Les noms et les logos appartiennent à leurs propriétaires.

## Licence

APL TV est gratuit, et son code source est visible par tous : tu peux le lire, apprendre avec, utiliser l'app et aider à l'améliorer. Il est sous la [licence PolyForm Strict 1.0.0](LICENSE) : tu peux utiliser APL TV pour tout usage non commercial, mais tu ne peux pas en publier une copie ni une version modifiée, gratuite ou payante, ni le vendre ou t'en servir pour gagner de l'argent. Les avantages facultatifs Supporter et À vie financent son développement.

- Les contributions sont les bienvenues : [CONTRIBUTING.md](CONTRIBUTING.md) te permet de modifier le code pour proposer ta modification ici en pull request (en ouvrir une veut dire accepter son accord des contributeurs).
- Les noms et les logos (APL TV, APL Launcher, APL Suite) ne font pas partie de la licence : voir [TRADEMARKS.md](TRADEMARKS.md).
- Pour tout usage que la licence n'autorise pas, écris à [contact@aplsuite.com](mailto:contact@aplsuite.com).
- Les versions d'avant la 2.0 ont été publiées sous licence MIT et la gardent.
- Les bibliothèques et les polices des autres gardent leur propre licence (listées dans les Crédits).

Les polices SF Pro et les sons de l'interface ne sont pas dans ce dépôt : APL Launcher Setup copie ceux que tu as.
