const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  dbQuery: (sql, params, actor) => ipcRenderer.invoke('db-query', { sql, params, actor }),
  login: (email, password) => ipcRenderer.invoke('auth-login', { email, password }),
  verifyToken: (token) => ipcRenderer.invoke('auth-verify', { token }),
  updateAccount: (details) => ipcRenderer.invoke('auth-update-account', details),
  backupDatabase: () => ipcRenderer.invoke('db-backup'),
  restoreDatabase: () => ipcRenderer.invoke('db-restore'),
  autoBackupStatus: () => ipcRenderer.invoke('auto-backup-status'),
  pickAutoBackupFolder: () => ipcRenderer.invoke('auto-backup-folder'),
  openAutoBackupFolder: () => ipcRenderer.invoke('auto-backup-open'),
  shareWhatsApp: (text, phone) => ipcRenderer.invoke('share-whatsapp', { text, phone }),
  pickReportsFolder: (title) => ipcRenderer.invoke('reports-pick-folder', { title }),
  saveReports: (subfolder, files) => ipcRenderer.invoke('reports-save', { subfolder, files }),
  openReportsFolder: () => ipcRenderer.invoke('reports-open-folder'),
  prepareStatement: (file) => ipcRenderer.invoke('statement-prepare', { file }),
  shareWhatsAppFile: (text, phone, file) => ipcRenderer.invoke('share-whatsapp-file', { text, phone, file }),
  openingTemplate: (cutoverDate, currency) => ipcRenderer.invoke('opening-template', { cutoverDate, currency }),
  openingRead: () => ipcRenderer.invoke('opening-read'),
  openingImport: (payload) => ipcRenderer.invoke('opening-import', payload),
  openingRemove: (actor) => ipcRenderer.invoke('opening-remove', { actor }),
  clearRecords: (actor) => ipcRenderer.invoke('records-clear', { actor }),
});
