const { contextBridge, ipcRenderer, webFrame } = require('electron');

contextBridge.exposeInMainWorld('notesAPI', {
  zoom: value => webFrame.setZoomFactor(value / 100),
  syncAccount: (operation, value) => ipcRenderer.invoke('notes:sync-account', operation, value),
  load: () => ipcRenderer.invoke('notes:load'),
  isTrial: () => ipcRenderer.invoke('notes:is-trial'),
  about: action => ipcRenderer.invoke('notes:about', action),
  reload: () => ipcRenderer.send('notes:reload'),
  loginStart: (enabled) => ipcRenderer.invoke('notes:login-start', enabled),
  locale: (language) => ipcRenderer.invoke('notes:locale', language),
  save: (state, reason) => ipcRenderer.invoke('notes:save', state, reason),
  syncRequest: (request) => ipcRenderer.invoke('notes:sync-request', request),
  file: (action, value) => ipcRenderer.invoke('notes:file', action, value),
  purge: (ids) => ipcRenderer.invoke('notes:purge', ids),
  onCloseComplete: (callback) => ipcRenderer.on('notes:close-complete', () => callback()),
  onCloseRequest: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('notes:close-request', listener);
    ipcRenderer.send('notes:close-handler-ready');
    return () => ipcRenderer.removeListener('notes:close-request', listener);
  },
  finishClose: () => ipcRenderer.send('notes:close-ready'),
});
