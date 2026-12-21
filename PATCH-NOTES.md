# 1.0.8 — what changed from the shipped 1.0.7, and why

Source recovered from `NexaFit-Setup-1.0.7.zip` → `resources/app.asar` (the
`nexa-fit-desktop` repo was emptied on 2026-12-18, so the asar was the only copy).

## The reload is now triggered by focus and never interrupts a form

`main.js`

| | 1.0.7 | 1.0.8 |
|---|---|---|
| Build check at launch | yes | yes |
| Check when the window regains focus | no | yes, at most once a minute |
| Background safety check | every 5 min | every 5 min |
| Reload guard | none: the 5-minute check reloads even mid-form | a form with a changed field, a focused text field or an open dialog defers it |
| When deferred | n/a | a small note appears, and the reload lands by itself as soon as the page is quiet (checked every 20 s) |
| Take it now | n/a | click the note, or Ctrl+Shift+R |
| Dirty test | n/a | field values compared with the values the page loaded with, so a pre-filled edit form is clean and a saved+cleared form returns to clean |

`preload.js` gains `NexaBuild.reloadNow()` for the note's button.

## Self-update actually works again

- 1.0.7 shipped **without** `resources/app-update.yml`, so `electron-updater` had no
  repo to look at and every check failed silently.
- 1.0.8 declares `build.publish` (github → `nexafit-badr/nexa-fit-desktop`), so
  electron-builder writes `app-update.yml` into the build and `latest.yml` into the
  release. The check runs at launch and every 6 h; the user is asked before download.
- Change the repo in one place if the release should live in `nexa-fit-downloads`.

## Packaging

- Real NSIS installer, per-user (no admin prompt), Start-menu entry, desktop
  shortcut, uninstall entry; plus a portable ZIP to match what is on the site today.
- `artifactName: NexaFit-Setup-${version}.${ext}` — the same shape as every older release.
- Icon generated from the site's `icon-192.png`.
- Electron pinned to 33.4.11, the runtime 1.0.7 was built with.

## Not proven here

- The NSIS build itself needs Windows; it was not produced in this environment.
- The end-to-end "installed app picked up a new deploy by itself" on a real Windows
  machine. The mechanism is proven on Linux against a stand-in site (see `test/`).
