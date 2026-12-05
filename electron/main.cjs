/**
 * AccessoryPro - Electron Main Process
 * Windows Desktop Application Entry Point
 */

const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');

const DesktopDatabase = require('./database.cjs');
const DesktopBackupManager = require('./backup.cjs');
const { getDeviceSecretKey, encryptAES256, decryptAES256 } = require('./security.cjs');

let mainWindow = null;
let db = null;
let backupManager = null;
let autoBackupInterval = null;

const isDev = process.env.NODE_ENV === 'development' || !app.isPackaged;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1366,
    height: 820,
    minWidth: 1024,
    minHeight: 680,
    backgroundColor: '#0B0E17',
    title: 'Shivaji Mobile — Desktop Accessories Stock Manager & Secure FRP Register',
    icon: path.join(__dirname, '../public/icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  mainWindow.removeMenu();

  if (isDev && process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
    mainWindow.webContents.openDevTools();
  } else {
    const indexPath = path.join(__dirname, '../dist/index.html');
    if (fs.existsSync(indexPath)) {
      mainWindow.loadFile(indexPath);
    } else {
      mainWindow.loadURL('http://localhost:3000');
    }
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// Initialize system services
async function initServices() {
  const userDataPath = app.getPath('userData');
  console.log(`[AccessoryPro] User Data Path: ${userDataPath}`);

  db = new DesktopDatabase(userDataPath);
  await db.init();

  backupManager = new DesktopBackupManager(userDataPath);

  // Trigger initial startup backup
  backupManager.createAutomaticBackup();

  // Set up daily backup timer (every 24 hours)
  autoBackupInterval = setInterval(() => {
    console.log('[AccessoryPro] Running scheduled auto-backup...');
    backupManager.createAutomaticBackup();
  }, 24 * 60 * 60 * 1000);
}

// Register IPC Handlers
function setupIpcHandlers() {
  const userDataPath = app.getPath('userData');
  const secretKey = getDeviceSecretKey(userDataPath);

  ipcMain.handle('db:init', async () => {
    await db.init();
    return true;
  });

  ipcMain.handle('db:run', (event, sql, params) => {
    return db.run(sql, params);
  });

  ipcMain.handle('db:query', (event, sql, params) => {
    return db.query(sql, params);
  });

  ipcMain.handle('db:transaction', (event, operations) => {
    return db.transaction(operations);
  });

  ipcMain.handle('db:integrityCheck', () => {
    return db.integrityCheck();
  });

  ipcMain.handle('db:stats', () => {
    return db.getStats();
  });

  ipcMain.handle('backup:triggerAuto', () => {
    return backupManager.createAutomaticBackup();
  });

  ipcMain.handle('backup:getDir', () => {
    return backupManager.backupDir;
  });

  ipcMain.handle('backup:exportEncrypted', async (event, password) => {
    const { filePath } = await dialog.showSaveDialog(mainWindow, {
      title: 'Export Encrypted SQLite Database Backup',
      defaultPath: `AccessoryPro_Encrypted_Backup_${new Date().toISOString().slice(0, 10)}.db.enc`,
      filters: [{ name: 'Encrypted Database (*.db.enc)', extensions: ['enc', 'db.enc'] }]
    });

    if (filePath) {
      backupManager.exportEncryptedDb(filePath, password);
      return { success: true, filePath };
    }
    return { success: false, cancelled: true };
  });

  ipcMain.handle('backup:restoreEncrypted', async (event, password) => {
    const { filePaths } = await dialog.showOpenDialog(mainWindow, {
      title: 'Select Encrypted Backup File to Restore',
      filters: [{ name: 'Encrypted Database (*.db.enc, *.enc)', extensions: ['enc', 'db.enc'] }],
      properties: ['openFile']
    });

    if (filePaths && filePaths.length > 0) {
      backupManager.restoreEncryptedDb(filePaths[0], password);
      // Reinitialize DB
      await db.init();
      return { success: true, filePath: filePaths[0] };
    }
    return { success: false, cancelled: true };
  });

  ipcMain.handle('dialog:save', async (event, options) => {
    return dialog.showSaveDialog(mainWindow, options);
  });

  ipcMain.handle('dialog:open', async (event, options) => {
    return dialog.showOpenDialog(mainWindow, options);
  });

  ipcMain.handle('print:slip', async (event, htmlContent) => {
    const printWindow = new BrowserWindow({
      show: false,
      webPreferences: { nodeIntegration: false }
    });
    await printWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(htmlContent)}`);
    printWindow.webContents.print({ silent: false, printBackground: true }, (success, err) => {
      printWindow.close();
    });
    return true;
  });

  ipcMain.handle('app:info', () => {
    return {
      appName: 'Shivaji Mobile Accessories Stock Manager',
      version: app.getVersion(),
      userData: userDataPath,
      platform: process.platform,
      arch: process.arch
    };
  });
}

app.whenReady().then(async () => {
  await initServices();
  setupIpcHandlers();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (autoBackupInterval) clearInterval(autoBackupInterval);
  if (db) db.save();
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
