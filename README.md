<div align="center">

<img src="client/public/icons/icon-192.png" width="96" alt="" />

# Ludorr

**Your whole game library, every platform, shared with friends.**

All your games in one place, whether they come from Steam, a console or a shelf, each with a score, a review, and an answer to "what are we playing tonight?".

[![Docker image](https://github.com/nathan71370/ludorr/actions/workflows/docker.yml/badge.svg)](https://github.com/nathan71370/ludorr/actions/workflows/docker.yml)
[![MIT license](https://img.shields.io/badge/license-MIT-black)](LICENSE)

<a href="https://buymeacoffee.com/AzRoDoRzA"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me a Coffee" height="40"></a>

</div>

![The library: a grid of game covers with their platform and score](docs/screenshots/library.png)

## What it does

- **One library for everything**: 41 platforms, from the Game Boy to the Switch 2, with cover art, genres and game modes pulled from IGDB. A game you own on several machines is still a single entry.
- **Imports**: Steam, Epic Games, PlayStation, Xbox, Nintendo and Meta Quest, with playtime when the service provides it (you can type it in yourself otherwise). Syncing again never touches your scores or reviews, and never brings back a game you removed by hand.
- **A score out of 10 and a review** for each game, plus a "to rate" queue for the ones you played and never scored.
- **What are we playing?**: type a sentence ("something short for two on the couch") and Ludorr draws a game from your library. A small language model reads the sentence once you have pasted your own API key in the settings (a free Groq key is enough); otherwise it falls back to keywords.
- **Where you are with each game**: playing, finished, retired (played a lot, cannot be finished, not playing any more), dropped or to play. A game you played in the last two weeks moves to "playing" by itself after a sync. Plus the average time to finish it (from IGDB), which the pick can use ("something short").
- **Lists and rankings**: a top 10, games to play in co-op, whatever you like; drag to reorder.
- **Wishlist**: the games you want but do not own yet, and who among your friends already has them. The ones that are not out yet are listed by release date, and the bell tells you the day they come out.
- **With friends**: everyone has an account, can browse the others' libraries and reviews read-only, and can look up the **games in common** with one or several people.
- **Game night vote**: from the games in common, start a vote; everyone ticks the games they are up for, the results show live, and the winner comes with its launch button.
- **Alerts on your phone**: a vote a friend started, its result, your year in review. Each person turns them on per device in the settings; the keys are created by the server itself, there is nothing to configure.
- **MCP server**: plug an assistant such as Claude into your library, to look things up, score games or add them by talking. Each person creates their own token in the settings (see [MCP server](#mcp-server)).
- **Latest news and recommendations**: what the others added, rated or finished, and the games you own, never played, and that they scored 8 or more.
- **Year in review**: games added, rated and finished this year, your best ones, your genres, and the group's favourite.
- **Open in the launcher**: on a computer, a game's page opens it in Steam, Epic Games, the Xbox app or Battle.net.
- **Stats**: genres you play, genres you rate best, your scores, platforms, solo versus multiplayer, release years, hours played.
- **In English or French**: each person picks their language in the settings; without a choice, the app follows the device.
- Light and dark themes, designed for phones, installable as an app.

| A game's page | Games in common |
| --- | --- |
| ![A game's page: score out of 10, review, and the platforms it is owned on](docs/screenshots/game.png) | ![Games owned by three members, sorted by the group's average score](docs/screenshots/common.png) |

| Stats | Dark theme |
| --- | --- |
| ![Stats: genres played, favourite genres by average score](docs/screenshots/stats.png) | ![The library in the dark theme](docs/screenshots/library-dark.png) |

<div align="center">
<img src="docs/screenshots/phone.png" width="320" alt="The library on a phone, with the navigation bar at the bottom" />
</div>

## Install

All you need is Docker. The image is prebuilt for `linux/amd64` and `linux/arm64`.

```bash
docker run -d --name ludorr -p 3000:3000 -v ludorr-data:/data ghcr.io/nathan71370/ludorr:latest
```

Then open http://localhost:3000: Ludorr asks you to create the first account, which becomes the admin. With Docker Compose, grab [`compose.yaml`](compose.yaml) and [`.env.example`](.env.example) (copy it to `.env`), then run:

```bash
docker compose up -d
```

Behind Traefik, [`compose.traefik.yaml`](compose.traefik.yaml) does the same without publishing a port. To build the image from source instead of pulling it, add [`compose.build.yaml`](compose.build.yaml).

> [!IMPORTANT]
> As soon as Ludorr is reachable from outside your local network, serve it over **https** behind a reverse proxy and set `PUBLIC_ORIGIN` to its address: the session cookie is then only sent over https.

All the data lives in a single file, `/data/ludorr.db`: backing up the volume is enough.

## Accounts

`AUTH_MODE` decides who can get in.

| Value | What you get |
| --- | --- |
| `local` (default) | Ludorr manages the accounts: a username and a password. The first account created is the admin. Nobody else can sign up without an **invite link** the admin creates from their settings (valid 7 days, single use). Forgotten password: from the same place, the admin creates a link to choose a new one. No e-mail, nothing to configure. |
| `none` | No login, a single user (named by `LUDORR_USER`), no Members tab. Anyone who can reach the address can read and change everything: keep it on your local network or behind a VPN. |
| `oidc` | Sign-in is delegated to **your own OpenID Connect provider** (Authentik, Keycloak, Authelia, Pocket ID, Zitadel…): see [below](#sign-in-with-your-own-openid-connect-provider). Default as soon as `OIDC_ISSUER` is set. |

Switching from `none` to `local` keeps the library: the first account created takes it over.

Passwords are hashed with scrypt, sessions last 60 days, and five failed attempts in a row lock a username for fifteen minutes.

### Sign in with your own OpenID Connect provider

With `AUTH_MODE=oidc`, Ludorr keeps no password: people sign in at your OpenID Connect provider (authorization code flow with PKCE, through [`oidc-app-auth`](https://github.com/nathan71370/oidc-app-auth)). Create a confidential client at the provider with:

- redirect URI: `<APP_URL>/auth/callback`
- post-logout redirect URI: `<APP_URL>/`

then set these variables ([`compose.oidc.yaml`](compose.oidc.yaml) does it on top of either compose file):

| Variable | Purpose | Default |
| --- | --- | --- |
| `APP_URL` | public address of Ludorr, without a path (`https://games.example.com`); https, except on `localhost` | required |
| `OIDC_ISSUER` | issuer URL of your provider | required |
| `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` | the client registered at the provider | required |
| `OIDC_SCOPES` | scopes to request | `openid profile email` |
| `OIDC_GROUPS_CLAIM` | claim holding the person's groups | `groups` |
| `OIDC_ADMIN_GROUP` | members of this group are Ludorr's admins | `admin` |
| `OIDC_ALLOWED_GROUPS` | comma-separated; when set, only these groups (and admins) get in | everyone the provider lets through |

- **Who gets in** is decided by the provider (restrict the client there), or by `OIDC_ALLOWED_GROUPS`.
- **Who is admin**: whoever has `OIDC_ADMIN_GROUP` among the groups the provider sends. Many providers only send groups for a specific scope: add it to `OIDC_SCOPES` (often `groups`), otherwise nobody is admin. Add `offline_access` too if your provider needs it to issue refresh tokens.
- **Members** are the people who have signed in to Ludorr at least once; their name and picture follow the provider (`name` and `picture` claims). Someone with no game and no wish yet stays out of the member lists until they add one.
- **Data** is tied to the pair (issuer, `sub`): Ludorr gives each person its own number at their first sign-in and never changes it. Changing `OIDC_ISSUER` therefore makes everyone a new person. A `sub` that is a plain number keeps that number.
- **My account**: the settings screen links to `/auth/account`, which sends the person to the provider's own account page and back. It works with a provider that announces that page as `account_endpoint` in its discovery document; with any other provider the route answers 404.
- Rotating the client secret signs everyone out. If the provider is down, signed-in people keep their session until their access token expires, then get a "try again" page.

> [!NOTE]
> Upgrading from the former `sso` mode: it no longer exists, and Ludorr refuses to start with `AUTH_MODE=sso` rather than fall back to another mode. Set `AUTH_MODE=oidc` and the variables above; `AUTH_INTERNAL_URL`, `AUTH_PUBLIC_URL` and `AUTH_APP_SLUG` are no longer read. Libraries stay with their owners as long as the provider's `sub` is the number they were stored under.

## Keys

All of them are optional: without a key, the feature that needs it is switched off and the app says so on screen.

| Variable | Used for | Without it |
| --- | --- | --- |
| `IGDB_CLIENT_ID`, `IGDB_CLIENT_SECRET` | the game database (covers, genres, modes); a free application to create at [dev.twitch.tv/console/apps](https://dev.twitch.tv/console/apps) | games are added by name only, no imports |
| `STEAM_API_KEY` | the Steam import; [steamcommunity.com/dev/apikey](https://steamcommunity.com/dev/apikey) | no Steam import |
| `HOME_URL` | a home button in the header, leading to a start page that lists your apps (`https://start.example.com`) | no home button |
| `SECRET_KEY` | encrypting linked accounts' tokens and members' API keys in the database; a long random string (`openssl rand -hex 32`) | no Epic or console imports, no language model for "What are we playing?" |
Never change `SECRET_KEY` once in service: every linked account would have to be linked again, and every API key pasted again.

### The language model of "What are we playing?"

There is no key for the whole instance: each member pastes their own in **Settings → "What are we playing?" assistant**, so nobody pays for anybody else. The page explains how to get a free one from [Groq](https://console.groq.com/keys) (no credit card); a Claude key (`sk-ant-…`) or any OpenAI-compatible service works too. The key is checked, stored encrypted with `SECRET_KEY`, and only serves its owner's requests. Without a key, the sentence is read by keywords.

Coming from a version that had `LLM_API_KEY` in the environment: the first administrator to open the app after the upgrade inherits that key on their account, once. Then remove `LLM_API_KEY`, `LLM_PROVIDER`, `LLM_BASE_URL` and `LLM_MODEL` from the environment.

## MCP server

Ludorr has an [MCP](https://modelcontextprotocol.io) server at `/mcp`, so an assistant can read and update a library: list and filter games, read one, score and review it, set its progress, add or remove a game, set a platform's playtime, read the stats, and draw a game from a sentence.

Each person creates their own token in **Settings → Assistant (MCP server)**. It is shown once, only its hash is stored, and it gives access to that person's games and nothing else: not the rest of the app, not the other members. Making a new token or deleting it cuts the old one off. The token is sent as `Authorization: Bearer <token>`; `/mcp` is the only address that works without a session, so it must be reachable by the assistant (use HTTPS).

With Claude Code:

```bash
claude mcp add --transport http ludorr https://your-ludorr.example/mcp --header "Authorization: Bearer <token>"
```

## Linking accounts

Each member links their own accounts from their settings (click on your username), where every procedure is explained step by step. Recognised games land in the library, the others in a "to check" list.

| Service | What you paste | Playtime |
| --- | --- | --- |
| Steam | your profile address (public, "Game details" included) | yes |
| Epic Games | a code shown by Epic's login page | no |
| PlayStation | an `npsso` token read on Sony's website | yes |
| Nintendo | a link copied from Nintendo's login page | yes |
| Xbox | a personal [OpenXBL](https://xbl.io) key, a free third-party service | when the game reports it |
| Meta Quest | a cookie read on Meta's website | no |

> [!WARNING]
> **Only the Steam import uses an official API.** Epic, PlayStation, Nintendo and Meta Quest are read through the same endpoints their own apps use, without any agreement from these companies; Xbox goes through a third-party service, which therefore sees the account's data. These imports can stop working overnight (games already imported stay), and using them falls under each service's terms: it is up to each person to decide whether to link their account. Pasted tokens are encrypted in the database with `SECRET_KEY` and only leave the server to talk to the service they belong to.

## Development

Node 26. A single container in production: a [Hono](https://hono.dev) server with SQLite (`node:sqlite`), and a React + Vite client.

```bash
npm install
npm run seed   # demo data for members 1, 2 and 3 (empty database only)
npm run dev    # client on http://localhost:5185, API on port 3005
npm test
npm run typecheck
```

In development, one user and two other made-up members are set up for you (`DEV_USER`, `DEV_MEMBERS`), with no login. To work on the real sign-in screens: `AUTH_MODE=local npm run dev`.

Code comments and test names are mostly in French. Each screen keeps its French and English texts side by side at the top of its file (`msgs(…)` in `client/src/i18n.ts`); the server does the same for its messages (`server/src/i18n.ts`). Contributions are welcome, new languages included.

## Support

Ludorr is free and stays that way. If it is useful to you, you can buy me a coffee.

<a href="https://buymeacoffee.com/AzRoDoRzA"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me a Coffee" height="48"></a>

## Trademarks

Platform logos are only used to say which machine a game is on. They are trademarks of their respective owners, with whom Ludorr has no affiliation; their sources are listed in [`client/src/assets/platforms/SOURCES.md`](client/src/assets/platforms/SOURCES.md). Game data comes from [IGDB](https://www.igdb.com). The games shown in the screenshots are demo data.

## License

[MIT](LICENSE).
