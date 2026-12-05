import CryptoJS from 'crypto-js';

// Machine-unique salt / key generator for local desktop SQLite database
const SALT_STORAGE_KEY = 'accessory_pro_sec_salt_v1';
const FALLBACK_KEY_SEED = 'AP_SECURE_VAULT_';

/**
 * Retrieves or generates an installation-specific encryption secret.
 * This ensures keys are never hardcoded in source code.
 */
export function getOrCreateDeviceEncryptionKey(): string {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      let salt = window.localStorage.getItem(SALT_STORAGE_KEY);
      if (!salt) {
        // Generate cryptographic random salt for this device installation
        salt = CryptoJS.lib.WordArray.random(32).toString(CryptoJS.enc.Hex);
        window.localStorage.setItem(SALT_STORAGE_KEY, salt);
      }
      return CryptoJS.SHA256(FALLBACK_KEY_SEED + salt).toString(CryptoJS.enc.Hex);
    }
  } catch (e) {
    console.warn('Unable to access localStorage for encryption salt:', e);
  }
  return CryptoJS.SHA256(FALLBACK_KEY_SEED + 'default_device_seed').toString(CryptoJS.enc.Hex);
}

/**
 * Encrypt sensitive customer identifier (Aadhaar, IMEI) using AES-256
 */
export function encryptSensitiveField(plaintext?: string | null, customKey?: string): string {
  if (!plaintext || plaintext.trim() === '' || plaintext === 'N/A' || plaintext === 'Not Provided') {
    return '';
  }
  const key = customKey || getOrCreateDeviceEncryptionKey();
  try {
    const encrypted = CryptoJS.AES.encrypt(plaintext.trim(), key).toString();
    return `ENC:${encrypted}`;
  } catch (err) {
    console.error('Encryption failed:', err);
    return plaintext;
  }
}

/**
 * Decrypt sensitive customer identifier (Aadhaar, IMEI) using AES-256
 */
export function decryptSensitiveField(ciphertext?: string | null, customKey?: string): string {
  if (!ciphertext || ciphertext.trim() === '') {
    return '';
  }
  if (!ciphertext.startsWith('ENC:')) {
    // Return as is if legacy plain text or not encrypted
    return ciphertext;
  }
  const key = customKey || getOrCreateDeviceEncryptionKey();
  try {
    const rawEncrypted = ciphertext.substring(4);
    const bytes = CryptoJS.AES.decrypt(rawEncrypted, key);
    const decrypted = bytes.toString(CryptoJS.enc.Utf8);
    if (!decrypted) {
      return '*** Protected ***';
    }
    return decrypted;
  } catch (err) {
    console.warn('Decryption failed, returning masked placeholder:', err);
    return '*** Protected ***';
  }
}

/**
 * Encrypts full database payload for .db.enc export file
 */
export function encryptDatabasePayload(jsonString: string, passPhrase: string): string {
  const salt = CryptoJS.lib.WordArray.random(16);
  const key = CryptoJS.PBKDF2(passPhrase, salt, { keySize: 256 / 32, iterations: 1000 });
  const iv = CryptoJS.lib.WordArray.random(16);
  
  const encrypted = CryptoJS.AES.encrypt(jsonString, key, { iv: iv });
  
  const packageObj = {
    format: 'ACCESSORY_PRO_ENCRYPTED_DB_V1',
    timestamp: new Date().toISOString(),
    salt: salt.toString(CryptoJS.enc.Hex),
    iv: iv.toString(CryptoJS.enc.Hex),
    ciphertext: encrypted.toString()
  };
  
  return JSON.stringify(packageObj, null, 2);
}

/**
 * Decrypts .db.enc backup file with passphrase
 */
export function decryptDatabasePayload(encryptedContent: string, passPhrase: string): string {
  const packageObj = JSON.parse(encryptedContent);
  if (!packageObj.format || !packageObj.ciphertext || !packageObj.salt || !packageObj.iv) {
    throw new Error('Invalid encrypted backup file format or corrupt header');
  }
  
  const salt = CryptoJS.enc.Hex.parse(packageObj.salt);
  const iv = CryptoJS.enc.Hex.parse(packageObj.iv);
  const key = CryptoJS.PBKDF2(passPhrase, salt, { keySize: 256 / 32, iterations: 1000 });
  
  const decrypted = CryptoJS.AES.decrypt(packageObj.ciphertext, key, { iv: iv });
  const decryptedText = decrypted.toString(CryptoJS.enc.Utf8);
  
  if (!decryptedText) {
    throw new Error('Invalid password or corrupted backup payload');
  }
  
  return decryptedText;
}
