# Nexa Fit — desktop shell (Windows)

The desktop app is a thin Electron window around the live admin at
https://nexa-fit-badr.pages.dev/admin. It holds no copy of the site: every page
comes from the network, so a deploy reaches every installed app without anyone
reinstalling anything.

## What it does

- Loads the live admin, with a cache-busting stamp on every launch.
- Clears the HTTP cache and any old service worker at launch.
- Reads `build.json` from the site and, when the published build stamp changes,
  clears the cache and reloads the window.
- Asks again when the window regains focus (at most once a minute) and on a
  5-minute timer, so a window left open all day still picks up a deploy.
- Never reloads while someone is mid-form: a changed field, a focused text
  input or an open dialog defers the reload to the next quiet moment. A small
  note appears instead, and the user can take the update on the spot.
- Keeps the login password on the machine through the OS keychain (safeStorage).
- Plays the check-in sounds itself, so page audio rules cannot silence them.
- Updates its own shell through electron-updater + `latest.yml` on GitHub releases.

## Build

A GitHub Actions workflow (`.github/workflows/release.yml`) builds the installer on
`windows-latest` and publishes it to this repo's releases:

- push a tag `v1.0.8` (or run the workflow by hand), and the release appears with
  `NexaFit-Setup-1.0.8.exe`, its blockmap and `latest.yml`.

Locally, on Windows: `npm install` then `npm run dist:local`.

## Layout

- `main.js` — the shell: window, cache/version sync, updater, camera permission, vault IPC.
- `preload.js` — the bridge the page talks to (`NexaAudio`, `NexaVault`, `NexaBuild`).
- `audio/` — the Arabic check-in clips the shell plays.
- `build/icon.ico` — app and installer icon.
