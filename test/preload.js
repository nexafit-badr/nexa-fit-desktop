'use strict';
/* Bridge for the page: the password can be kept on this machine, encrypted
   by the OS keychain through Electron's safeStorage. The page never sees the stored
   bytes, only a decrypted value it puts in the field.
   NexaBuild lets the page ask for the update that the shell is holding back. */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('NexaAudio', {
  play: name => ipcRenderer.invoke('audio:play', name)
});
contextBridge.exposeInMainWorld('NexaVault', {
  set: (email, password) => ipcRenderer.invoke('vault:set', { email, password }),
  get: email => ipcRenderer.invoke('vault:get', { email }),
  list: () => ipcRenderer.invoke('vault:list'),
  clear: () => ipcRenderer.invoke('vault:clear')
});
contextBridge.exposeInMainWorld('NexaBuild', {
  reloadNow: () => ipcRenderer.invoke('build:reload')
});
