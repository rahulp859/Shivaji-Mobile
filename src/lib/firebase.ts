/// <reference types="vite/client" />
import { initializeApp, FirebaseApp } from 'firebase/app';
import { getAuth, Auth, GoogleAuthProvider } from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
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
const hasJsonConfig = !!firebaseAppletConfig.apiKey && !isPlaceholder(firebaseAppletConfig.apiKey);

const configSource = hasEnvConfig ? {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
  firestoreDatabaseId: import.meta.env.VITE_FIREBASE_DATABASE_ID || ""
} : {
  apiKey: firebaseAppletConfig.apiKey,
  authDomain: firebaseAppletConfig.authDomain,
  projectId: firebaseAppletConfig.projectId,
  storageBucket: firebaseAppletConfig.storageBucket,
  messagingSenderId: firebaseAppletConfig.messagingSenderId,
  appId: firebaseAppletConfig.appId,
  firestoreDatabaseId: firebaseAppletConfig.firestoreDatabaseId || ""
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

if (isFirebaseConfigured) {
  try {
    app = initializeApp(firebaseConfig);
    auth = getAuth(app);
    
    // Connect to Firestore with IndexedDB persistentLocalCache (100% offline-first + multi-tab sync)
    const rawDatabaseId = ((configSource as any).firestoreDatabaseId || '').trim();
    const customDatabaseId = rawDatabaseId && rawDatabaseId !== '(default)' ? rawDatabaseId : undefined;
    try {
      const multiTabSettings = {
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager()
        })
      };
      db = customDatabaseId
        ? initializeFirestore(app, multiTabSettings, customDatabaseId)
        : initializeFirestore(app, multiTabSettings);
    } catch {
      try {
        const singleTabSettings = {
          localCache: persistentLocalCache()
        };
        db = customDatabaseId
          ? initializeFirestore(app, singleTabSettings, customDatabaseId)
          : initializeFirestore(app, singleTabSettings);
      } catch {
        db = customDatabaseId ? getFirestore(app, customDatabaseId) : getFirestore(app);
      }
    }
  } catch (error) {
    console.error("Firebase initialization failed:", error);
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

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth?.currentUser?.uid,
      email: auth?.currentUser?.email,
      emailVerified: auth?.currentUser?.emailVerified,
      isAnonymous: auth?.currentUser?.isAnonymous,
      tenantId: auth?.currentUser?.tenantId,
      providerInfo: auth?.currentUser?.providerData?.map(provider => ({
        providerId: provider.providerId,
        email: provider.email,
      })) || []
    },
    operationType,
    path
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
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

