<div align="center">

<img src="client/public/icons/icon-192.png" width="96" alt="" />

# Ludorr

**Sa ludothèque, toutes plateformes, à partager entre amis.**

Tous ses jeux au même endroit, qu'ils viennent de Steam, d'une console ou d'une étagère, avec une note, un avis, et de quoi répondre à « à quoi on joue ce soir ? ».

[![Image Docker](https://github.com/nathan71370/ludorr/actions/workflows/docker.yml/badge.svg)](https://github.com/nathan71370/ludorr/actions/workflows/docker.yml)
[![Licence MIT](https://img.shields.io/badge/licence-MIT-black)](LICENSE)

</div>

> **In short (English).** Ludorr is a small self-hosted app to catalogue your video games across every platform (Steam, Epic, PlayStation, Xbox, Nintendo, Meta Quest, physical copies), rate them out of 10 and share your library with a few friends. It runs as a single Docker container with a SQLite file and its own accounts (invite links, no e-mail). The interface is in French only for now; translations are welcome.

## Ce que ça fait

- **Une bibliothèque pour tout** : 41 plateformes, du Game Boy à la Switch 2, avec la jaquette, les genres et les modes de jeu tirés d'IGDB. Un même jeu possédé sur plusieurs machines ne fait qu'une fiche.
- **Des imports** : Steam, Epic Games, PlayStation, Xbox, Nintendo et Meta Quest, avec le temps de jeu quand le service le donne. Une resynchronisation ne touche jamais aux notes ni aux avis, et ne fait pas revenir un jeu retiré à la main.
- **Une note sur 10 et un avis** par jeu, et une file « À noter » pour ceux qu'on a finis sans rien dire.
- **À quoi on joue ?** : une phrase (« un truc court à deux sur le canapé ») et Ludorr tire un jeu de la bibliothèque. Un petit modèle de langage lit la phrase s'il y en a un de configuré, sinon des mots-clés.
- **Entre amis** : chacun a son compte, voit les bibliothèques et les avis des autres en lecture seule, et peut chercher les **jeux en commun** avec une ou plusieurs personnes.
- **Des stats** : par plateforme, par genre, par année, et la répartition de ses notes.
- Clair et sombre, pensé pour le téléphone, installable comme une application.

## Installation

Il faut Docker, rien d'autre. L'image est déjà construite (`linux/amd64` et `linux/arm64`).

```bash
docker run -d --name ludorr -p 3000:3000 -v ludorr-data:/data ghcr.io/nathan71370/ludorr:latest
```

Puis ouvre http://localhost:3000 : Ludorr fait créer le premier compte, qui en devient l'admin. Avec Docker Compose, récupère [`compose.yaml`](compose.yaml) et [`.env.example`](.env.example) (à copier en `.env`), puis lance :

```bash
docker compose up -d
```

Derrière Traefik, [`compose.traefik.yaml`](compose.traefik.yaml) fait la même chose sans publier de port. Pour construire l'image depuis les sources, ajoute [`compose.build.yaml`](compose.build.yaml).

> [!IMPORTANT]
> Dès que Ludorr sort de ton réseau local, sers-le en **https** derrière un proxy et indique son adresse dans `PUBLIC_ORIGIN` : le cookie de connexion n'est alors envoyé qu'en https.

Les données tiennent dans un seul fichier, `/data/ludorr.db` : sauvegarder le volume suffit.

## Comptes

`AUTH_MODE` choisit qui peut entrer.

| Valeur | Ce que ça donne |
| --- | --- |
| `local` (défaut) | Ludorr tient les comptes : un pseudo et un mot de passe. Le premier compte créé est l'admin. Personne d'autre ne peut s'inscrire sans un **lien d'invitation** que l'admin crée dans ses réglages (valable 7 jours, une seule fois). Mot de passe oublié : l'admin crée, au même endroit, un lien pour en choisir un nouveau. Pas d'e-mail, rien à configurer. |
| `none` | Aucune connexion, un seul utilisateur (son pseudo : `LUDORR_USER`), pas d'onglet Membres. Quiconque atteint l'adresse lit et modifie tout : à garder sur son réseau local ou derrière un VPN. |
| `sso` | Le montage de l'auteur, branché sur son propre service d'identité ([`compose.sso.yaml`](compose.sso.yaml)). Il ne te servira sans doute pas. |

Passer de `none` à `local` garde la bibliothèque : le premier compte créé la reprend.

Les mots de passe sont hachés avec scrypt, les sessions durent 60 jours, et cinq échecs de suite sur un pseudo le bloquent un quart d'heure.

## Clés

Toutes sont facultatives : sans une clé, la fonction concernée s'éteint et l'app le dit à l'écran.

| Variable | Sert à | Sans elle |
| --- | --- | --- |
| `IGDB_CLIENT_ID`, `IGDB_CLIENT_SECRET` | la base de jeux (jaquettes, genres, modes) ; application gratuite à créer sur [dev.twitch.tv/console/apps](https://dev.twitch.tv/console/apps) | ajout par nom seul, aucun import |
| `STEAM_API_KEY` | l'import Steam ; [steamcommunity.com/dev/apikey](https://steamcommunity.com/dev/apikey) | pas d'import Steam |
| `SECRET_KEY` | chiffrer en base les jetons des comptes reliés ; une longue chaîne aléatoire (`openssl rand -hex 32`) | pas d'import Epic ni console |
| `LLM_API_KEY`, `LLM_BASE_URL`, `LLM_MODEL` | le petit modèle « compatible OpenAI » qui lit la phrase de « À quoi on joue ? » (Groq par défaut, gratuit) | lecture par mots-clés |

Ne change jamais `SECRET_KEY` une fois en service : tous les comptes reliés devraient se reconnecter.

## Relier ses comptes

Chacun relie ses comptes dans ses réglages (clic sur son pseudo), où chaque marche à suivre est détaillée. Les jeux reconnus arrivent dans la bibliothèque, les autres dans « À vérifier ».

| Service | Ce qu'on colle | Temps de jeu |
| --- | --- | --- |
| Steam | l'adresse de son profil (public, « Détails des jeux » compris) | oui |
| Epic Games | un code affiché par la page de connexion Epic | non |
| PlayStation | un jeton `npsso` lu sur le site de Sony | oui |
| Nintendo | un lien copié sur la page de connexion Nintendo | oui |
| Xbox | une clé personnelle [OpenXBL](https://xbl.io), service tiers gratuit | quand le jeu le déclare |
| Meta Quest | un cookie lu sur le site de Meta | non |

> [!WARNING]
> **Seul l'import Steam passe par un accès officiel.** Epic, PlayStation, Nintendo et Meta Quest sont lus par les mêmes chemins que leurs propres applications, sans accord de ces sociétés ; Xbox passe par un service tiers qui voit donc les données du compte. Ces imports peuvent cesser de marcher du jour au lendemain (les jeux déjà importés restent), et leur usage relève des conditions de chaque service : à chacun de voir s'il veut y relier son compte. Les jetons collés sont chiffrés en base avec `SECRET_KEY` et ne quittent le serveur que pour parler au service concerné.

## Développement

Node 24. Un seul conteneur en production : serveur [Hono](https://hono.dev) + SQLite (`node:sqlite`), client React + Vite.

```bash
npm install
npm run seed   # données de démo pour les membres 1, 2 et 3 (base vide seulement)
npm run dev    # client sur http://localhost:5185, API sur le port 3005
npm test
npm run typecheck
```

En dev, un utilisateur et deux autres membres fictifs sont posés d'office (`DEV_USER`, `DEV_MEMBERS`), sans connexion. Pour travailler sur les vrais écrans de connexion : `AUTH_MODE=local npm run dev`.

Les contributions sont les bienvenues ; une traduction de l'interface serait un bon premier chantier.

## Marques

Les logos de plateformes servent uniquement à dire sur quelle machine est un jeu. Ce sont des marques de leurs propriétaires respectifs, avec lesquels Ludorr n'a aucun lien ; leurs sources sont listées dans [`client/src/assets/platforms/SOURCES.md`](client/src/assets/platforms/SOURCES.md). Les données de jeux viennent d'[IGDB](https://www.igdb.com).

## Licence

[MIT](LICENSE).
