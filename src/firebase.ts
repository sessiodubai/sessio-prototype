import { applicationDefault, cert, getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore, Firestore } from 'firebase-admin/firestore';

let db: Firestore | null = null;
let failed = false;

/** Firestore is only used when a service account is configured. */
export function firebaseEnabled(): boolean {
  return Boolean(process.env.FIREBASE_SERVICE_ACCOUNT_JSON || process.env.GOOGLE_APPLICATION_CREDENTIALS);
}

export function getDb(): Firestore | null {
  if (!firebaseEnabled() || failed) return null;
  if (db) return db;
  try {
    const apps = getApps();
    const app = apps.length
      ? apps[0]
      : initializeApp({
          credential: process.env.FIREBASE_SERVICE_ACCOUNT_JSON
            ? cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON))
            : applicationDefault(),
          projectId: process.env.FIREBASE_PROJECT_ID,
        });
    const databaseId = process.env.FIREBASE_DATABASE_ID;
    db = databaseId ? getFirestore(app, databaseId) : getFirestore(app);
    db.settings({ ignoreUndefinedProperties: true });
    return db;
  } catch (e) {
    failed = true;
    console.error('[firebase] init failed, falling back to memory:', (e as Error).message);
    return null;
  }
}

export function persistenceMode(): 'firestore' | 'memory' {
  return getDb() ? 'firestore' : 'memory';
}
