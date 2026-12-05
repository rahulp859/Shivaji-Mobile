/**
 * AccessoryPro - Electron Security & Hardware Key Derivation
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

function getDeviceSecretKey(userDataPath) {
  const secretFilePath = path.join(userDataPath, 'data', '.vault_secret');
  try {
    if (fs.existsSync(secretFilePath)) {
      return fs.readFileSync(secretFilePath, 'utf8').trim();
    }
    // Generate 256-bit cryptographically secure installation key
    const newKey = crypto.randomBytes(32).toString('hex');
    fs.mkdirSync(path.dirname(secretFilePath), { recursive: true });
    fs.writeFileSync(secretFilePath, newKey, { encoding: 'utf8', mode: 0o600 });
    return newKey;
  } catch (err) {
    console.error('Failed to manage secret key file:', err);
    return crypto.createHash('sha256').update('ACCESSORY_PRO_FALLBACK_DEVICE_KEY').digest('hex');
  }
}

function encryptAES256(text, key) {
  if (!text) return '';
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv('aes-256-cbc', Buffer.from(key, 'hex'), iv);
  let encrypted = cipher.update(text, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  return `ENC:${iv.toString('hex')}:${encrypted}`;
}

function decryptAES256(encryptedToken, key) {
  if (!encryptedToken || !encryptedToken.startsWith('ENC:')) return encryptedToken;
  try {
    const parts = encryptedToken.split(':');
    if (parts.length < 3) return encryptedToken;
    const iv = Buffer.from(parts[1], 'hex');
    const ciphertext = parts[2];
    const decipher = crypto.createDecipheriv('aes-256-cbc', Buffer.from(key, 'hex'), iv);
    let decrypted = decipher.update(ciphertext, 'hex', 'utf8');
    decrypted += decipher.final('utf8');
    return decrypted;
  } catch (e) {
    return '*** Protected ***';
  }
}

module.exports = {
  getDeviceSecretKey,
  encryptAES256,
  decryptAES256
};
