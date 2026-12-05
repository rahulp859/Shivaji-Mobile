/**
 * AccessoryPro - Electron Automated and Encrypted Backup System
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

class DesktopBackupManager {
  constructor(userDataPath) {
    this.userDataPath = userDataPath;
    this.backupDir = path.join(userDataPath, 'backups');
    this.dataDir = path.join(userDataPath, 'data');
    this.dbPath = path.join(this.dataDir, 'shop.db');
    this.ensureDirs();
  }

  ensureDirs() {
    if (!fs.existsSync(this.backupDir)) {
      fs.mkdirSync(this.backupDir, { recursive: true });
    }
    if (!fs.existsSync(this.dataDir)) {
      fs.mkdirSync(this.dataDir, { recursive: true });
    }
  }

  createAutomaticBackup() {
    try {
      if (!fs.existsSync(this.dbPath)) return null;

      const now = new Date();
      const timestamp = now.toISOString().replace(/[:.]/g, '-');
      const backupFilename = `auto_backup_shop_${timestamp}.db`;
      const targetPath = path.join(this.backupDir, backupFilename);

      fs.copyFileSync(this.dbPath, targetPath);
      console.log(`[AutoBackup] Backup created at ${targetPath}`);

      // Prune old backups (keep last 10)
      this.pruneOldBackups(10);
      return targetPath;
    } catch (err) {
      console.error('[AutoBackup] Error creating backup:', err);
      return null;
    }
  }

  pruneOldBackups(maxRetention = 10) {
    try {
      const files = fs.readdirSync(this.backupDir)
        .filter(f => f.startsWith('auto_backup_shop_') && f.endsWith('.db'))
        .map(f => ({
          name: f,
          path: path.join(this.backupDir, f),
          time: fs.statSync(path.join(this.backupDir, f)).mtime.getTime()
        }))
        .sort((a, b) => b.time - a.time);

      if (files.length > maxRetention) {
        const toDelete = files.slice(maxRetention);
        toDelete.forEach(file => {
          try {
            fs.unlinkSync(file.path);
            console.log(`[AutoBackup] Pruned old backup: ${file.name}`);
          } catch (e) {}
        });
      }
    } catch (e) {
      console.warn('[AutoBackup] Error pruning backups:', e);
    }
  }

  exportEncryptedDb(targetFilePath, password) {
    if (!fs.existsSync(this.dbPath)) {
      throw new Error('Database file shop.db does not exist');
    }

    const dbBytes = fs.readFileSync(this.dbPath);
    const salt = crypto.randomBytes(16);
    const key = crypto.pbkdf2Sync(password, salt, 100000, 32, 'sha256');
    const iv = crypto.randomBytes(16);

    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(dbBytes), cipher.final()]);
    const tag = cipher.getAuthTag();

    const backupPayload = {
      format: 'ACCESSORY_PRO_SQLITE_ENC_V1',
      created_at: new Date().toISOString(),
      salt: salt.toString('hex'),
      iv: iv.toString('hex'),
      tag: tag.toString('hex'),
      data: encrypted.toString('base64')
    };

    fs.writeFileSync(targetFilePath, JSON.stringify(backupPayload, null, 2), 'utf8');
    return true;
  }

  restoreEncryptedDb(sourceFilePath, password) {
    if (!fs.existsSync(sourceFilePath)) {
      throw new Error('Backup file does not exist');
    }

    const raw = fs.readFileSync(sourceFilePath, 'utf8');
    const payload = JSON.parse(raw);

    if (payload.format !== 'ACCESSORY_PRO_SQLITE_ENC_V1') {
      throw new Error('Unsupported backup file format');
    }

    const salt = Buffer.from(payload.salt, 'hex');
    const iv = Buffer.from(payload.iv, 'hex');
    const tag = Buffer.from(payload.tag, 'hex');
    const encrypted = Buffer.from(payload.data, 'base64');

    const key = crypto.pbkdf2Sync(password, salt, 100000, 32, 'sha256');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);

    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);

    // Create safety backup of current db before restoring
    this.createAutomaticBackup();

    fs.writeFileSync(this.dbPath, decrypted);
    return true;
  }
}

module.exports = DesktopBackupManager;
