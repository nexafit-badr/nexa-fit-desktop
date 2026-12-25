'use strict';
/* Nexa Fit desktop shell: a thin window around the deployed admin.
 It always loads the live site, never a cached copy, and updates itself from
 the public release repo, telling the owner when a new version is ready. */
const { app, BrowserWindow, Menu, shell, session, dialog, ipcMain, safeStorage } = require('electron');
const { execFile } = require('child_process');
const path = require('path');
const fs = require('fs');
const { autoUpdater } = require('electron-updater');

const APP_URL = 'https://nexa-fit-badr.pages.dev/admin';
const SITE = 'https://nexa-fit-badr.pages.dev';
const HOME = 'nexa-fit-badr.pages.dev';
const VERSION = app.getVersion();

/* how often the focus path is allowed to ask the site for its build stamp */
const FOCUS_CHECK_MS = 60 * 1000;
/* while a build is waiting on a busy page, how often we re-test for idleness */
const PENDING_RETRY_MS = 20 * 1000;
/* the slow safety net for a window left open all day */
const INTERVAL_CHECK_MS = 5 * 60 * 1000;

let win = null;
let lastFocusCheck = 0;
let pendingBuild = '';

/* ---- announcements: the shell plays the clip itself, so no page audio policy can silence it ---- */
const CLIP_DIR = path.join(__dirname, 'audio');
function clipPath(name){
 const safe = String(name || '').replace(/[^a-z0-9_.-]/gi, '');
 if (!safe) return null;
 const full = path.join(CLIP_DIR, safe);
 if (!full.startsWith(CLIP_DIR)) return null;
 return fs.existsSync(full) ? full : null;
}
function playNative(file){
 return new Promise(resolve => {
 try{
 if (process.platform === 'win32'){
 execFile('powershell', ['-NoProfile','-WindowStyle','Hidden','-Command',
 "(New-Object Media.SoundPlayer '"+file.replace(/'/g,"''")+"').PlaySync()"], {windowsHide:true}, err => resolve(!err));
 } else {
 const player = process.platform === 'darwin' ? 'afplay' : 'mpg123';
 execFile(player, [file], err => resolve(!err));
 }
 }catch(e){ resolve(false) }
 });
}
ipcMain.handle('audio:play', async (_ev, name) => {
 const file = clipPath(name);
 if (!file) { try{console.log('audio: no clip ' + name)}catch(e){} ; return { ok:false, reason:'no-clip' } }
 const ok = await playNative(file);
 try{ console.log('audio: shell played ' + path.basename(file) + ' -> ' + (ok ? 'ok' : 'failed')) }catch(e){}
 return { ok:true, file: path.basename(file), played: ok };
});

/* a stale page is worse than a slow one: wipe the http cache and any old
 service worker before the first load, and give every load a fresh stamp */
async function freshStart() {
 try { await session.defaultSession.clearCache(); } catch {}
}
async function clearWebStorage() {
 try { await session.defaultSession.clearStorageData({ storages: ['serviceworkers', 'cachestorage'] }); } catch {}
}

/* ---- a deploy must never be masked by the shell's own http cache ----
 The page watches build.json too, but the shell is the last line: whenever the stamp the site
 publishes differs from the one this machine last loaded, the cache and the stored service
 worker go, and the window reloads from the network.

 Reloading is only safe when nobody is in the middle of something: a receptionist typing a
 registration must never lose it to a deploy. So the reload path asks the page whether it is
 busy (any field changed since the page loaded, a focused text field, or an open dialog) and
 waits for a quiet moment instead of forcing it. */
const STAMP_FILE = () => path.join(app.getPath('userData'), 'build-stamp.txt');
function readStamp(){ try { return String(fs.readFileSync(STAMP_FILE(), 'utf8') || '').trim() } catch { return '' } }
function writeStamp(v){ try { fs.writeFileSync(STAMP_FILE(), String(v || '')) } catch {} }

async function fetchStamp(){
 try {
 const res = await fetch(SITE + '/build.json?t=' + Date.now(), { cache: 'no-store' });
 if (!res.ok) return '';
 const j = await res.json();
 return String((j && j.v) || '');
 } catch { return '' }
}

/* Baseline for "did the user touch anything": the values the fields had when the
 page loaded. An edit form that arrives pre-filled is therefore clean, and a form
 that is cleared after saving goes back to clean by itself. */
function armDirtyFlag(){
 if (!win || win.isDestroyed()) return;
 win.webContents.executeJavaScript(
 '(function(){try{' +
 'window.__nexaBase=new WeakMap();' +
 'document.querySelectorAll("input,textarea,select").forEach(function(el){' +
 'window.__nexaBase.set(el,(el.type==="checkbox"||el.type==="radio")?(el.defaultChecked?"1":"0"):String(el.value||""))});' +
 '}catch(e){}})()', true).catch(() => {});
}

/* true when reloading right now would throw away something the user typed */
async function pageBusy(){
 if (!win || win.isDestroyed()) return true;
 try {
 return await win.webContents.executeJavaScript(
 '(function(){try{' +
 'var el=document.activeElement;' +
 'var typing=!!el&&/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)&&!el.readOnly&&!el.disabled;' +
 'var modal=!!document.querySelector("[role=dialog],[aria-modal=true],dialog[open]");' +
 'var base=window.__nexaBase||new WeakMap();var dirty=false;' +
 'document.querySelectorAll("input,textarea,select").forEach(function(n){' +
 'if(dirty||n.disabled||n.readOnly)return;' +
 'var t=n.type;if(t==="hidden"||t==="submit"||t==="button"||t==="reset"||t==="file"||t==="image")return;' +
 'var now=(t==="checkbox"||t==="radio")?(n.checked?"1":"0"):String(n.value||"");' +
 'var was=base.has(n)?base.get(n):((t==="checkbox"||t==="radio")?(n.defaultChecked?"1":"0"):"");' +
 'if(now!==was)dirty=true});' +
 'return !!(dirty||typing||modal);' +
 '}catch(e){return true}})()', true);
 } catch (e) {
 /* if we cannot tell, assume busy: never yank a form */
 return true;
 }
}

function showPendingNote(){
 if (!win || win.isDestroyed()) return;
 win.webContents.executeJavaScript(
 '(function(){try{' +
 'if(document.getElementById("nexa-build-note"))return;' +
 'var d=document.createElement("div");d.id="nexa-build-note";' +
 'd.style.cssText="position:fixed;bottom:14px;left:14px;z-index:2147483000;background:#111;color:#fff;' +
 'font:600 13px/1.5 system-ui,Segoe UI,sans-serif;padding:10px 14px;border-radius:10px;' +
 'box-shadow:0 6px 20px rgba(0,0,0,.28);direction:rtl;cursor:pointer;opacity:.96";' +
 'd.textContent="فيه تحديث جديد — هيتنزّل لوحده أول ما تخلص، أو دوس هنا";' +
 'd.onclick=function(){try{window.NexaBuild.reloadNow()}catch(e){}};' +
 'document.body.appendChild(d);' +
 '}catch(e){}})()', true).catch(() => {});
}

async function reloadToBuild(stamp){
 await freshStart();
 writeStamp(stamp);
 pendingBuild = '';
 if (win && !win.isDestroyed()) {
 try { win.webContents.reloadIgnoringCache() } catch {}
 }
}

/* mode 'launch': cache is wiped before the first load, nothing to reload yet.
 mode 'live' : a running window; reload only at a safe moment. */
async function syncBuildStamp(mode){
 const fresh = await fetchStamp();
 if (!fresh) return false;
 if (readStamp() === fresh) { pendingBuild = ''; return false; }

 if (mode !== 'live') {
 await freshStart();
 writeStamp(fresh);
 return true;
 }

 if (await pageBusy()) {
 pendingBuild = fresh;
 try { console.log('build stamp ' + fresh + ': page busy, reload deferred'); } catch {}
 showPendingNote();
 return false;
 }

 try { console.log('build stamp ' + fresh + ': cache cleared, reloading'); } catch {}
 await reloadToBuild(fresh);
 return true;
}

/* the user chose to take the update now, even with a form open */
ipcMain.handle('build:reload', async () => {
 const stamp = pendingBuild || readStamp();
 try { console.log('build stamp: manual reload'); } catch {}
 await reloadToBuild(stamp);
 return true;
});

/* the scan page needs the camera: Electron denies every permission by default,
 and Windows WebView2 gives no prompt at all, so allow the video device here */
function allowCamera() {
 const ses = session.defaultSession;
 try {
 ses.setPermissionRequestHandler((wc, permission, callback, details) => {
 if (permission === 'media') {
 const types = (details && details.mediaTypes) || [];
 return callback(types.length === 0 || types.indexOf('video') >= 0);
 }
 return callback(false);
 });
 } catch (e) {}
 try {
 ses.setPermissionCheckHandler((wc, permission) => permission === 'media');
 } catch (e) {}
 try {
 ses.setDevicePermissionHandler((details) => details && details.deviceType === 'videoinput');
 } catch (e) {}
}


/* ---- شاشة خطأ عربية بدل الشاشة البيضا ---- */
const ERROR_HTML = `<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>مفيش اتصال</title>
<body style="margin:0;font-family:'Segoe UI',Tahoma,Arial;background:#f4f6f8;color:#16212b;display:flex;align-items:center;justify-content:center;height:100vh">
<div style="max-width:520px;padding:28px;text-align:center">
<div style="font-size:44px;margin-bottom:6px">&#128246;</div>
<h1 style="font-size:22px;margin:0 0 10px">مفيش اتصال بالموقع</h1>
<p style="color:#5f6f7e;font-size:15px;line-height:1.7;margin:0 0 22px">
البرنامج مش قادر يوصل للسيرفر. اتأكد إن النت شغال وجرّب تاني — البيانات محفوظة على السيرفر ومفيش حاجة ضاعت.</p>
<a href="nexa-retry://go" style="display:block;background:#0f9d58;color:#fff;text-decoration:none;font-weight:800;font-size:17px;padding:14px;border-radius:12px;margin-bottom:10px">إعادة المحاولة</a>
<a href="nexa-browser://go" style="display:block;background:#e9eef3;color:#16212b;text-decoration:none;font-weight:700;font-size:15px;padding:12px;border-radius:12px">افتح في المتصفح</a>
<p style="color:#8a97a3;font-size:12px;margin-top:18px">Nexa Fit · النسخة __VERSION__</p>
</div></body></html>`;

let loadAttempts = 0;
let errorShown = false;
function loadApp() {
  if (!win || win.isDestroyed()) return;
  errorShown = false;
  loadApp();
}
function showErrorScreen() {
  if (!win || win.isDestroyed()) return;
  errorShown = true;
  const html = ERROR_HTML.replace('__VERSION__', VERSION);
  win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  try { if (!win.isVisible()) win.show() } catch (e) {}
}

function createWindow() {
 win = new BrowserWindow({
 width: 1280,
 height: 880,
 minWidth: 900,
 minHeight: 620,
 backgroundColor: '#ffffff',
 title: 'Nexa Fit ' + VERSION,
 autoHideMenuBar: true,
 show: false,
 webPreferences: {
 contextIsolation: true,
 nodeIntegration: false,
 sandbox: true,
 spellcheck: false,
 preload: path.join(__dirname, 'preload.js')
 }
 });

 win.once('ready-to-show', () => { try { win.show() } catch (e) {} });
 setTimeout(() => { try { if (win && !win.isDestroyed() && !win.isVisible()) win.show() } catch (e) {} }, 5000);

 win.webContents.on('did-fail-load', (ev, code, desc, url, isMainFrame) => {
   if (!isMainFrame) return;
   if (code === -3) return;
   try { console.log('load failed ' + code + ' ' + desc + ' ' + url) } catch (e) {}
   if (errorShown) return;
   if (loadAttempts < 2) {
     loadAttempts++;
     setTimeout(() => { try { win.webContents.reloadIgnoringCache() } catch (e) { loadApp() } }, 1500 * loadAttempts);
     return;
   }
   clearWebStorage().then(showErrorScreen).catch(showErrorScreen);
 });

 win.webContents.on('render-process-gone', () => {
   try { console.log('renderer gone') } catch (e) {}
   if (loadAttempts < 2) { loadAttempts++; setTimeout(loadApp, 1200); return; }
   showErrorScreen();
 });

 win.webContents.on('will-navigate', (event, url) => {
   if (url.indexOf('nexa-retry://') === 0) {
     event.preventDefault();
     loadAttempts = 0;
     loadApp();
     return;
   }
   if (url.indexOf('nexa-browser://') === 0) {
     event.preventDefault();
     shell.openExternal(APP_URL);
   }
 });

 win.webContents.on('did-finish-load', () => { loadAttempts = 0; });
 /* the build number stays on screen: the page sets its own title, we append ours */
 win.webContents.on('page-title-updated', (ev, title) => {
 ev.preventDefault();
 win.setTitle(title.replace(/\s*·\s*v?[0-9.]+$/, '') + ' · v' + VERSION);
 });
 win.loadURL(APP_URL + '?app=' + VERSION + '&t=' + Date.now());

 /* a reload clears the dirty flag with the page, so re-arm it on every load */
 win.webContents.on('dom-ready', armDirtyFlag);

 const isSite = url => {
 try { const u = new URL(url); return u.protocol === 'https:' && u.hostname.endsWith(HOME); }
 catch { return false; }
 };
 win.webContents.setWindowOpenHandler(({ url }) => {
 if (isSite(url)) win.loadURL(url);
 else if (/^https?:/i.test(url)) shell.openExternal(url);
 return { action: 'deny' };
 });
 win.webContents.on('did-create-window', child => { try { child.close(); } catch {} });

 win.webContents.on('will-navigate', (event, url) => {
 if (!isSite(url)) {
 event.preventDefault();
 if (/^https?:/i.test(url)) shell.openExternal(url);
 }
 });

 /* coming back to the window is the natural moment to pick up a deploy:
 the user just arrived, so a reload costs him nothing */
 win.on('focus', () => {
 const now = Date.now();
 if (now - lastFocusCheck < FOCUS_CHECK_MS) return;
 lastFocusCheck = now;
 syncBuildStamp('live').catch(() => {});
 });

 /* ctrl+shift+r: force a clean reload by hand */
 win.webContents.on('before-input-event', (event, input) => {
 if (input.type === 'keyDown' && input.control && input.shift && String(input.key).toLowerCase() === 'r') {
 event.preventDefault();
 freshStart().then(() => { try { win.webContents.reloadIgnoringCache() } catch {} });
 }
 });

 win.on('closed', () => { win = null; });
 return win;
}

/* ---- self update: check the public release repo, ask, then install on restart ---- */
function setupUpdater() {
 autoUpdater.autoDownload = false;
 autoUpdater.autoInstallOnAppQuit = true;
 autoUpdater.logger = null;

 autoUpdater.on('update-available', info => {
 const parent = win || undefined;
 dialog.showMessageBox(parent, {
 type: 'info',
 title: 'فيه تحديث جديد',
 message: 'فيه نسخة أحدث من تطبيق Nexa Fit (' + info.version + ').',
 detail: 'التنزيل بيشتغل في الخلفية والتطبيق هيتقفل ويفتح لوحده لما يخلص. تحب ننزّله دلوقتي؟',
 buttons: ['نزّل التحديث', 'بعدين'],
 defaultId: 0,
 cancelId: 1,
 noLink: true
 }).then(r => { if (r.response === 0) autoUpdater.downloadUpdate().catch(() => {}); });
 });

 autoUpdater.on('update-downloaded', info => {
 const parent = win || undefined;
 dialog.showMessageBox(parent, {
 type: 'info',
 title: 'التحديث جاهز',
 message: 'التحديث (' + info.version + ') اتنزّل. هنقفل التطبيق ونفتحه على النسخة الجديدة.',
 buttons: ['اقفل وثبّت', 'لما أقفل بنفسي'],
 defaultId: 0,
 cancelId: 1,
 noLink: true
 }).then(r => { if (r.response === 0) setImmediate(() => autoUpdater.quitAndInstall()); });
 });

 autoUpdater.on('error', err => { try { console.log('update error: ' + (err && err.message)); } catch {} });

 autoUpdater.checkForUpdates().catch(() => {});
 setInterval(() => autoUpdater.checkForUpdates().catch(() => {}), 6 * 60 * 60 * 1000);
}

/* ---- the saved password: encrypted by the OS, one entry per account email ---- */
const vaultFile = () => path.join(app.getPath('userData'), 'login.json');
function vaultRead() {
 try { return JSON.parse(fs.readFileSync(vaultFile(), 'utf8')) || {}; } catch { return {}; }
}
function vaultWrite(obj) {
 try { fs.writeFileSync(vaultFile(), JSON.stringify(obj), { mode: 0o600 }); } catch {}
}
ipcMain.handle('vault:set', (e, { email, password } = {}) => {
 if (!email || !password) return false;
 try {
 if (!safeStorage.isEncryptionAvailable()) return false;
 const all = vaultRead();
 all[email.toLowerCase()] = safeStorage.encryptString(password).toString('base64');
 vaultWrite(all);
 return true;
 } catch { return false }
});
ipcMain.handle('vault:get', (e, { email } = {}) => {
 try {
 if (!email || !safeStorage.isEncryptionAvailable()) return '';
 const enc = vaultRead()[email.toLowerCase()];
 if (!enc) return '';
 return safeStorage.decryptString(Buffer.from(enc, 'base64'));
 } catch { return '' }
});
ipcMain.handle('vault:list', () => { try { return Object.keys(vaultRead()); } catch { return [] } });
ipcMain.handle('vault:clear', () => { vaultWrite({}); return true; });

app.whenReady().then(async () => {
 Menu.setApplicationMenu(null);
 app.userAgentFallback = app.userAgentFallback + ' NexaFitDesktop/' + VERSION;
 await freshStart();
 await syncBuildStamp('launch');
 allowCamera();
 createWindow();
 setupUpdater();

 /* a window left open all day still picks up a new deploy, at a safe moment */
 setInterval(() => { syncBuildStamp('live').catch(() => {}) }, INTERVAL_CHECK_MS);

 /* a build that was deferred because the page was busy: keep testing until it is quiet */
 setInterval(() => {
 if (!pendingBuild || !win || win.isDestroyed()) return;
 pageBusy().then(busy => {
 if (busy) return;
 const stamp = pendingBuild;
 pendingBuild = '';
 try { console.log('build stamp ' + stamp + ': page idle, reloading'); } catch {}
 reloadToBuild(stamp).catch(() => {});
 }).catch(() => {});
 }, PENDING_RETRY_MS);

 app.on('activate', () => {
 if (BrowserWindow.getAllWindows().length === 0) createWindow();
 });
});

app.on('window-all-closed', () => {
 if (process.platform !== 'darwin') app.quit();
});

