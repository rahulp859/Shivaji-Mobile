/**
 * AccessoryPro - Electron Secure Preload Script
 * Context Isolation: true
 * Node Integration: false
 */

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  // --- Database operations ---
  dbInit: () => ipcRenderer.invoke('db:init'),
  dbRun: (sql, params) => ipcRenderer.invoke('db:run', sql, params),
  dbQuery: (sql, params) => ipcRenderer.invoke('db:query', sql, params),
  dbTransaction: (operations) => ipcRenderer.invoke('db:transaction', operations),
  dbIntegrityCheck: () => ipcRenderer.invoke('db:integrityCheck'),
  dbStats: () => ipcRenderer.invoke('db:stats'),

  // --- Encrypted Backups & Export ---
  exportEncryptedDb: (password) => ipcRenderer.invoke('backup:exportEncrypted', password),
  restoreEncryptedDb: (password) => ipcRenderer.invoke('backup:restoreEncrypted', password),
  triggerAutoBackup: () => ipcRenderer.invoke('backup:triggerAuto'),
  getBackupDir: () => ipcRenderer.invoke('backup:getDir'),

  // --- Native Dialogs & System ---
  showSaveDialog: (options) => ipcRenderer.invoke('dialog:save', options),
  showOpenDialog: (options) => ipcRenderer.invoke('dialog:open', options),
  printSlip: (htmlContent) => ipcRenderer.invoke('print:slip', htmlContent),
  getAppInfo: () => ipcRenderer.invoke('app:info')
});
