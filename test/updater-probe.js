'use strict';
/* Proves the updater reads latest.yml and detects a newer version.
   PROBE_MODE=real -> the published GitHub feed (expects "no update" at 1.0.8)
   PROBE_MODE=fake -> a local feed serving 1.0.9 (expects "update available")
   Nothing is downloaded or installed: autoDownload is off. */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { app } = require('electron');
const { autoUpdater } = require('electron-updater');

const MODE = process.env.PROBE_MODE || 'real';
const FAKE_PORT = 8099;
let server = null;
let finished = false;

function writeDevConfig(lines) {
  fs.writeFileSync(path.join(app.getAppPath(), 'dev-app-update.yml'), lines.join('\n') + '\n');
}

function finish(line) {
  if (finished) return;
  finished = true;
  console.log('RESULT ' + line);
  try { if (server) server.close(); } catch (e) {}
  setTimeout(() => app.quit(), 300);
}

app.whenReady().then(async () => {
  console.log('PROBE mode=' + MODE + ' runningVersion=' + app.getVersion() + ' appPath=' + app.getAppPath());
  autoUpdater.forceDevUpdateConfig = true;
  autoUpdater.autoDownload = false;
  autoUpdater.logger = {
    info: m => console.log('log info ' + m),
    warn: m => console.log('log warn ' + m),
    error: m => console.log('log error ' + m),
    debug: () => {}
  };

  if (MODE === 'fake') {
    const sha = 'A'.repeat(86) + '==';
    const yml = [
      'version: 1.0.9',
      'files:',
      '  - url: NexaFit-Setup-1.0.9.exe',
      '    sha512: ' + sha,
      '    size: 83026098',
      'path: NexaFit-Setup-1.0.9.exe',
      'sha512: ' + sha,
      'releaseDate: 2026-12-21T00:00:00.000Z',
      ''
    ].join('\n');
    server = http.createServer((req, res) => {
      res.writeHead(200, { 'content-type': 'text/yaml' });
      res.end(yml);
    }).listen(FAKE_PORT, '127.0.0.1');
    writeDevConfig(['provider: generic', 'url: http://127.0.0.1:' + FAKE_PORT + '/', 'updaterCacheDirName: nexa-fit-desktop-updater']);
  } else {
    writeDevConfig(['provider: github', 'owner: nexafit-badr', 'repo: nexa-fit-desktop', 'releaseType: release', 'updaterCacheDirName: nexa-fit-desktop-updater']);
  }

  autoUpdater.on('update-available', i => finish('update-available version=' + i.version));
  autoUpdater.on('update-not-available', i => finish('update-not-available latest=' + (i && i.version)));
  autoUpdater.on('error', e => finish('error ' + (e && e.message)));
  setTimeout(() => finish('timeout after 60s'), 60000);

  try {
    await autoUpdater.checkForUpdates();
  } catch (e) {
    finish('exception ' + e.message);
  }
});
