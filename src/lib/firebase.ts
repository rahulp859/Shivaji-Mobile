/// <reference types="vite/client" />
import { initializeApp, FirebaseApp } from 'firebase/app';
import { getAuth, Auth, GoogleAuthProvider } from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  setLogLevel,
  Firestore
} from 'firebase/firestore';
import firebaseAppletConfig from '../../firebase-applet-config.json';

// Use the firebase-applet-config.json configuration provided by AI Studio
const isPlaceholder = (key?: string) => {
  if (!key) return true;
  const k = key.toLowerCase();
  return k.includes('remixed') || k.includes('your_') || k.includes('your-') || k === '';
};

const hasEnvConfig = !!import.meta.env.VITE_FIREBASE_API_KEY && !isPlaceholder(import.meta.env.VITE_FIREBASE_API_KEY);

const configSource = hasEnvConfig ? {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
  firestoreDatabaseId: import.meta.env.VITE_FIREBASE_DATABASE_ID || ''
} : {
  apiKey: firebaseAppletConfig.apiKey,
  authDomain: firebaseAppletConfig.authDomain,
  projectId: firebaseAppletConfig.projectId,
  storageBucket: firebaseAppletConfig.storageBucket,
  messagingSenderId: firebaseAppletConfig.messagingSenderId,
  appId: firebaseAppletConfig.appId,
  firestoreDatabaseId: firebaseAppletConfig.firestoreDatabaseId || ''
};

const firebaseConfig = {
  apiKey: configSource.apiKey,
  authDomain: configSource.authDomain,
  projectId: configSource.projectId,
  storageBucket: configSource.storageBucket,
  messagingSenderId: configSource.messagingSenderId,
  appId: configSource.appId
};

const isFirebaseConfigured = !isPlaceholder(firebaseConfig.apiKey);

let app: FirebaseApp | null = null;
let auth: Auth | null = null;
let db: Firestore | null = null;

// Silence noisy SDK console warnings for transient mobile/WebView offline retries ([code=unavailable])
try {
  setLogLevel('silent');
} catch {
  // Ignore if SDK log level cannot be set
}

if (isFirebaseConfigured) {
  try {
    app = initializeApp(firebaseConfig);
    auth = getAuth(app);

    // Connect to Firestore with IndexedDB persistentLocalCache + experimentalAutoDetectLongPolling
    // so mobile data networks & Android WebViews automatically fall back to HTTPS long-polling
    // instead of failing on blocked WebChannel connections.
    const rawDatabaseId = ((configSource as any).firestoreDatabaseId || '').trim();
    const customDatabaseId = rawDatabaseId && rawDatabaseId !== '(default)' ? rawDatabaseId : undefined;

    try {
      const multiTabSettings = {
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager()
        }),
        experimentalAutoDetectLongPolling: true
      };
      db = customDatabaseId
        ? initializeFirestore(app, multiTabSettings, customDatabaseId)
        : initializeFirestore(app, multiTabSettings);
    } catch {
      try {
        const singleTabSettings = {
          localCache: persistentLocalCache(),
          experimentalAutoDetectLongPolling: true
        };
        db = customDatabaseId
          ? initializeFirestore(app, singleTabSettings, customDatabaseId)
          : initializeFirestore(app, singleTabSettings);
      } catch {
        db = customDatabaseId ? getFirestore(app, customDatabaseId) : getFirestore(app);
      }
    }
  } catch (error) {
    console.error('Firebase initialization failed:', error);
  }
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

/**
 * Detects transient offline / mobile network / WebChannel unreachable errors
 * so we handle them silently via the subtle header status pill instead of
 * spamming raw console errors or intrusive screen popups.
 */
export function isTransientOfflineError(error: unknown): boolean {
  if (!error) return false;
  const code = String((error as any)?.code || '').toLowerCase();
  const message = String(error instanceof Error ? error.message : error).toLowerCase();

  if (
    code === 'unavailable' ||
    code === 'firestore/unavailable' ||
    code === 'deadline-exceeded' ||
    code === 'aborted' ||
    code === 'cancelled'
  ) {
    return true;
  }

  return (
    message.includes('code=unavailable') ||
    message.includes('could not reach cloud firestore backend') ||
    message.includes('client is offline') ||
    message.includes('failed to get document because the client is offline') ||
    message.includes('network error') ||
    message.includes('transport errored') ||
    message.includes('fetch failed')
  );
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth?.currentUser?.uid,
      email: auth?.currentUser?.email,
      emailVerified: auth?.currentUser?.emailVerified,
      isAnonymous: auth?.currentUser?.isAnonymous,
      tenantId: auth?.currentUser?.tenantId,
      providerInfo: auth?.currentUser?.providerData?.map((provider) => ({
        providerId: provider.providerId,
        email: provider.email,
      })) || []
    },
    operationType,
    path
  };

  // Suppress noisy raw console logs for transient mobile/offline unavailable states
  if (!isTransientOfflineError(error)) {
    console.error('Firestore Error: ', JSON.stringify(errInfo));
  }
  return errInfo;
}

export function cleanFirestoreData<T extends Record<string, any>>(data: T): T {
  const clean: any = {};
  Object.keys(data).forEach((key) => {
    const val = data[key];
    if (val !== undefined) {
      if (Array.isArray(val)) {
        clean[key] = val.map((item) => {
          if (item !== null && typeof item === 'object' && !(item instanceof Date)) {
            return cleanFirestoreData(item);
          }
          return item;
        });
      } else if (val !== null && typeof val === 'object' && !(val instanceof Date)) {
        clean[key] = cleanFirestoreData(val);
      } else {
        clean[key] = val;
      }
    }
  });
  return clean;
}

export { auth, db };
export const googleProvider = new GoogleAuthProvider();
googleProvider.addScope('email');
googleProvider.addScope('profile');
export const isConfigured = isFirebaseConfigured;
