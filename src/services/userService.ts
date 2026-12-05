// Local User Management with Salted PBKDF2 PIN Hashing, Brute-Force Lockout, and Per-Device Recovery Key
import CryptoJS from 'crypto-js';

export type UserRole = 'admin' | 'staff';

export interface AppUser {
  id: string;
  name: string;
  role: UserRole;
  pin: string; // Stored as salted PBKDF2 hash ("pbkdf2$<salt>$<hash>")
  phone?: string;
  createdAt: string;
  lastLogin?: string;
  isActive: boolean;
}

export interface SecurityConfig {
  masterRecoveryKeyHash: string;
  securityQuestion: string;
  securityAnswerHash: string;
  isPinLockEnabled: boolean;
  requirePinOnStartup: boolean;
  autoLockMinutes: number; // 0 = disabled, 2, 5, 15, 30
  /** Stored only for Admin one-time display/copy inside Security Settings (never hardcoded in source) */
  deviceRecoveryKeyPreview?: string;
}

const USERS_STORAGE_KEY = 'app_local_users_v2';
const CURRENT_USER_KEY = 'app_active_user_session_v2';
const SECURITY_CONFIG_KEY = 'app_security_config_v2';
const LOCKOUT_STORAGE_KEY = 'app_pin_lockout_v1';

const PBKDF2_ITERATIONS = 10000;
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 30 * 1000;

function isHashedSecret(val?: string): boolean {
  return typeof val === 'string' && val.startsWith('pbkdf2$');
}

function hashSecret(plaintext: string): string {
  const salt = CryptoJS.lib.WordArray.random(16).toString(CryptoJS.enc.Hex);
  const derived = CryptoJS.PBKDF2(plaintext, salt, {
    keySize: 256 / 32,
    iterations: PBKDF2_ITERATIONS,
  }).toString(CryptoJS.enc.Hex);
  return `pbkdf2$${salt}$${derived}`;
}

function verifySecretHash(plaintext: string, storedValue: string): boolean {
  if (!plaintext || !storedValue) return false;
  if (!isHashedSecret(storedValue)) {
    return plaintext === storedValue;
  }
  const parts = storedValue.split('$');
  if (parts.length !== 3) return false;
  const [, salt, expectedHash] = parts;
  const derived = CryptoJS.PBKDF2(plaintext, salt, {
    keySize: 256 / 32,
    iterations: PBKDF2_ITERATIONS,
  }).toString(CryptoJS.enc.Hex);

  // Constant-time comparison
  if (derived.length !== expectedHash.length) return false;
  let diff = 0;
  for (let i = 0; i < derived.length; i++) {
    diff |= derived.charCodeAt(i) ^ expectedHash.charCodeAt(i);
  }
  return diff === 0;
}

function generateDeviceRecoveryKey(): string {
  const randomHex = CryptoJS.lib.WordArray.random(8).toString(CryptoJS.enc.Hex).toUpperCase();
  return `SHV-${randomHex.slice(0, 4)}-${randomHex.slice(4, 8)}-${randomHex.slice(8, 12)}`;
}

function createInitialUsers(): AppUser[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'usr_admin_default',
      name: 'Owner (Admin)',
      role: 'admin',
      pin: hashSecret('1234'),
      phone: '',
      createdAt: now,
      isActive: true,
    },
    {
      id: 'usr_staff_default',
      name: 'Counter Staff',
      role: 'staff',
      pin: hashSecret('0000'),
      phone: '',
      createdAt: now,
      isActive: true,
    },
  ];
}

function createInitialSecurityConfig(): SecurityConfig {
  const generatedKey = generateDeviceRecoveryKey();
  return {
    masterRecoveryKeyHash: hashSecret(generatedKey),
    deviceRecoveryKeyPreview: generatedKey,
    securityQuestion: 'What is the shop name or your favorite city?',
    securityAnswerHash: hashSecret('shivaji'),
    isPinLockEnabled: true,
    requirePinOnStartup: true,
    autoLockMinutes: 5,
  };
}

export function getStoredUsers(): AppUser[] {
  try {
    const raw = localStorage.getItem(USERS_STORAGE_KEY);
    if (!raw) {
      const legacyRaw = localStorage.getItem('app_local_users_v1');
      if (legacyRaw) {
        const parsedLegacy = JSON.parse(legacyRaw);
        if (Array.isArray(parsedLegacy) && parsedLegacy.length > 0) {
          const migrated = parsedLegacy.map((u: AppUser) => ({
            ...u,
            pin: isHashedSecret(u.pin) ? u.pin : hashSecret(String(u.pin || '1234').trim()),
          }));
          localStorage.setItem(USERS_STORAGE_KEY, JSON.stringify(migrated));
          return migrated;
        }
      }
      const initUsers = createInitialUsers();
      localStorage.setItem(USERS_STORAGE_KEY, JSON.stringify(initUsers));
      return initUsers;
    }

    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      // Auto-migrate any legacy plaintext PINs into salted PBKDF2 hashes
      let needsSave = false;
      const upgraded = parsed.map((u: AppUser) => {
        if (u.pin && !isHashedSecret(u.pin)) {
          needsSave = true;
          return { ...u, pin: hashSecret(String(u.pin).trim()) };
        }
        return u;
      });
      if (needsSave) {
        localStorage.setItem(USERS_STORAGE_KEY, JSON.stringify(upgraded));
      }
      return upgraded;
    }

    const initUsers = createInitialUsers();
    localStorage.setItem(USERS_STORAGE_KEY, JSON.stringify(initUsers));
    return initUsers;
  } catch {
    return createInitialUsers();
  }
}

export function saveStoredUsers(users: AppUser[]): void {
  try {
    localStorage.setItem(USERS_STORAGE_KEY, JSON.stringify(users));
  } catch (e) {
    console.error('Failed to save users', e);
  }
}

export function getStoredSecurityConfig(): SecurityConfig {
  try {
    const raw = localStorage.getItem(SECURITY_CONFIG_KEY);
    if (!raw) {
      const initCfg = createInitialSecurityConfig();
      localStorage.setItem(SECURITY_CONFIG_KEY, JSON.stringify(initCfg));
      return initCfg;
    }

    const parsed = JSON.parse(raw);
    let needsSave = false;

    // Migrate legacy plaintext securityAnswer or legacy hardcoded recovery key
    let securityAnswerHash = parsed.securityAnswerHash;
    if (!securityAnswerHash || !isHashedSecret(securityAnswerHash)) {
      const legacyAns = (parsed.securityAnswer || 'shivaji').trim().toLowerCase();
      securityAnswerHash = hashSecret(legacyAns);
      needsSave = true;
    }

    let masterRecoveryKeyHash = parsed.masterRecoveryKeyHash;
    let deviceRecoveryKeyPreview = parsed.deviceRecoveryKeyPreview;
    if (!masterRecoveryKeyHash || !isHashedSecret(masterRecoveryKeyHash)) {
      const freshKey = generateDeviceRecoveryKey();
      masterRecoveryKeyHash = hashSecret(freshKey);
      deviceRecoveryKeyPreview = freshKey;
      needsSave = true;
    }

    const normalized: SecurityConfig = {
      masterRecoveryKeyHash,
      deviceRecoveryKeyPreview,
      securityQuestion: parsed.securityQuestion || 'What is the shop name or your favorite city?',
      securityAnswerHash,
      isPinLockEnabled: parsed.isPinLockEnabled !== false,
      requirePinOnStartup: parsed.requirePinOnStartup !== false,
      autoLockMinutes: typeof parsed.autoLockMinutes === 'number' ? parsed.autoLockMinutes : 5,
    };

    if (needsSave || parsed.securityAnswer !== undefined || parsed.masterRecoveryKey !== undefined) {
      localStorage.setItem(SECURITY_CONFIG_KEY, JSON.stringify(normalized));
    }
    return normalized;
  } catch {
    return createInitialSecurityConfig();
  }
}

export function saveStoredSecurityConfig(updates: {
  securityQuestion?: string;
  newSecurityAnswer?: string;
  isPinLockEnabled?: boolean;
  requirePinOnStartup?: boolean;
  autoLockMinutes?: number;
}): SecurityConfig {
  const current = getStoredSecurityConfig();
  const next: SecurityConfig = {
    ...current,
    securityQuestion: updates.securityQuestion !== undefined ? updates.securityQuestion.trim() : current.securityQuestion,
    securityAnswerHash:
      updates.newSecurityAnswer && updates.newSecurityAnswer.trim().length > 0
        ? hashSecret(updates.newSecurityAnswer.trim().toLowerCase())
        : current.securityAnswerHash,
    isPinLockEnabled: updates.isPinLockEnabled !== undefined ? updates.isPinLockEnabled : current.isPinLockEnabled,
    requirePinOnStartup: updates.requirePinOnStartup !== undefined ? updates.requirePinOnStartup : current.requirePinOnStartup,
    autoLockMinutes: updates.autoLockMinutes !== undefined ? updates.autoLockMinutes : current.autoLockMinutes,
  };
  try {
    localStorage.setItem(SECURITY_CONFIG_KEY, JSON.stringify(next));
  } catch (e) {
    console.error('Failed to save security config', e);
  }
  return next;
}

export function regenerateDeviceRecoveryKey(): string {
  const current = getStoredSecurityConfig();
  const freshKey = generateDeviceRecoveryKey();
  const next: SecurityConfig = {
    ...current,
    masterRecoveryKeyHash: hashSecret(freshKey),
    deviceRecoveryKeyPreview: freshKey,
  };
  try {
    localStorage.setItem(SECURITY_CONFIG_KEY, JSON.stringify(next));
  } catch (e) {
    console.error('Failed to regenerate recovery key', e);
  }
  return freshKey;
}

export function getActiveSessionUser(): AppUser {
  try {
    const raw = localStorage.getItem(CURRENT_USER_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.id) {
        const users = getStoredUsers();
        const found = users.find((u) => u.id === parsed.id && u.isActive);
        if (found) return found;
      }
    }
  } catch {
    // fallback
  }
  const users = getStoredUsers();
  return users[0] || createInitialUsers()[0];
}

export function setActiveSessionUser(user: AppUser | null): void {
  try {
    if (user) {
      // Never store PIN hash inside the active session object
      const safeSession = {
        id: user.id,
        name: user.name,
        role: user.role,
        phone: user.phone || '',
        isActive: user.isActive,
      };
      localStorage.setItem(CURRENT_USER_KEY, JSON.stringify(safeSession));
    } else {
      localStorage.removeItem(CURRENT_USER_KEY);
    }
  } catch (e) {
    console.error('Failed to update session user', e);
  }
}

// Brute-force lockout helpers
export function getPinLockoutRemainingMs(): number {
  try {
    const raw = localStorage.getItem(LOCKOUT_STORAGE_KEY);
    if (!raw) return 0;
    const state = JSON.parse(raw) as { failedCount: number; lockedUntil: number };
    if (state.lockedUntil && Date.now() < state.lockedUntil) {
      return state.lockedUntil - Date.now();
    }
  } catch {
    // ignore
  }
  return 0;
}

function recordFailedPinAttempt(): { lockedMs: number; attemptsLeft: number } {
  try {
    const raw = localStorage.getItem(LOCKOUT_STORAGE_KEY);
    const state = raw ? (JSON.parse(raw) as { failedCount: number; lockedUntil: number }) : { failedCount: 0, lockedUntil: 0 };
    const nextCount = (state.failedCount || 0) + 1;
    if (nextCount >= MAX_FAILED_ATTEMPTS) {
      const lockedUntil = Date.now() + LOCKOUT_DURATION_MS;
      localStorage.setItem(LOCKOUT_STORAGE_KEY, JSON.stringify({ failedCount: 0, lockedUntil }));
      return { lockedMs: LOCKOUT_DURATION_MS, attemptsLeft: 0 };
    }
    localStorage.setItem(LOCKOUT_STORAGE_KEY, JSON.stringify({ failedCount: nextCount, lockedUntil: 0 }));
    return { lockedMs: 0, attemptsLeft: MAX_FAILED_ATTEMPTS - nextCount };
  } catch {
    return { lockedMs: 0, attemptsLeft: MAX_FAILED_ATTEMPTS };
  }
}

function clearPinLockout(): void {
  try {
    localStorage.removeItem(LOCKOUT_STORAGE_KEY);
  } catch {
    // ignore
  }
}

// User CRUD Helpers
export function addUser(name: string, role: UserRole, pin: string, phone = ''): { success: boolean; message: string; user?: AppUser } {
  if (!name.trim()) {
    return { success: false, message: 'User name is required' };
  }
  if (!pin || pin.trim().length < 4) {
    return { success: false, message: 'PIN must be at least 4 digits' };
  }

  const users = getStoredUsers();
  const newUser: AppUser = {
    id: `usr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: name.trim(),
    role,
    pin: hashSecret(pin.trim()),
    phone: phone.trim(),
    createdAt: new Date().toISOString(),
    isActive: true,
  };

  users.push(newUser);
  saveStoredUsers(users);
  return { success: true, message: 'New user added successfully!', user: newUser };
}

export function updateUser(id: string, updates: Partial<Omit<AppUser, 'id' | 'createdAt'>>): { success: boolean; message: string } {
  const users = getStoredUsers();
  const index = users.findIndex((u) => u.id === id);
  if (index === -1) {
    return { success: false, message: 'User not found' };
  }

  if (updates.role === 'staff' || updates.isActive === false) {
    const adminCount = users.filter((u) => u.role === 'admin' && u.isActive && u.id !== id).length;
    if (users[index].role === 'admin' && adminCount === 0) {
      return { success: false, message: 'At least one active Admin is required!' };
    }
  }

  const sanitizedUpdates = { ...updates };
  if (sanitizedUpdates.pin !== undefined) {
    const trimmedPin = sanitizedUpdates.pin.trim();
    if (!trimmedPin) {
      delete sanitizedUpdates.pin;
    } else if (!isHashedSecret(trimmedPin)) {
      if (trimmedPin.length < 4) {
        return { success: false, message: 'PIN must be at least 4 digits' };
      }
      sanitizedUpdates.pin = hashSecret(trimmedPin);
    }
  }

  users[index] = { ...users[index], ...sanitizedUpdates };
  saveStoredUsers(users);

  const current = getActiveSessionUser();
  if (current.id === id) {
    setActiveSessionUser(users[index]);
  }

  return { success: true, message: 'User updated successfully!' };
}

export function deleteUser(id: string): { success: boolean; message: string } {
  const users = getStoredUsers();
  const target = users.find((u) => u.id === id);
  if (!target) return { success: false, message: 'User not found' };

  if (target.role === 'admin') {
    const adminCount = users.filter((u) => u.role === 'admin' && u.id !== id).length;
    if (adminCount === 0) {
      return { success: false, message: 'You cannot delete the only Admin account!' };
    }
  }

  const filtered = users.filter((u) => u.id !== id);
  saveStoredUsers(filtered);

  const current = getActiveSessionUser();
  if (current.id === id) {
    setActiveSessionUser(filtered[0] || createInitialUsers()[0]);
  }

  return { success: true, message: 'User deleted successfully!' };
}

// Verification and Reset Functions
export function verifyUserPin(userId: string, enteredPin: string): { valid: boolean; lockedMs?: number; attemptsLeft?: number } {
  const remainingLock = getPinLockoutRemainingMs();
  if (remainingLock > 0) {
    return { valid: false, lockedMs: remainingLock, attemptsLeft: 0 };
  }
  if (!enteredPin) return { valid: false };

  const users = getStoredUsers();
  const user = users.find((u) => u.id === userId);
  if (!user) return { valid: false };

  const ok = verifySecretHash(enteredPin.trim(), user.pin);
  if (ok) {
    clearPinLockout();
    return { valid: true };
  }
  const failState = recordFailedPinAttempt();
  return { valid: false, lockedMs: failState.lockedMs, attemptsLeft: failState.attemptsLeft };
}

export function verifyMasterKey(enteredKey: string): boolean {
  if (!enteredKey) return false;
  const config = getStoredSecurityConfig();
  return verifySecretHash(enteredKey.trim().toUpperCase(), config.masterRecoveryKeyHash);
}

export function verifySecurityAnswer(enteredAnswer: string): boolean {
  if (!enteredAnswer) return false;
  const config = getStoredSecurityConfig();
  return verifySecretHash(enteredAnswer.trim().toLowerCase(), config.securityAnswerHash);
}

export function resetPinWithVerification(
  userId: string,
  verificationType: 'master_key' | 'security_question',
  verificationValue: string,
  newPin: string
): { success: boolean; message: string } {
  if (!newPin || newPin.trim().length < 4) {
    return { success: false, message: 'New PIN must be at least 4 digits!' };
  }

  if (verificationType === 'master_key') {
    if (!verifyMasterKey(verificationValue)) {
      return { success: false, message: 'Invalid Device Recovery Key!' };
    }
  } else if (verificationType === 'security_question') {
    if (!verifySecurityAnswer(verificationValue)) {
      return { success: false, message: 'Incorrect security answer!' };
    }
  }

  clearPinLockout();
  return updateUser(userId, { pin: newPin.trim() });
}
