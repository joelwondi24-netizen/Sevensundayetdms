import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type Auth,
  type User,
  type UserCredential,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';
import { getStorage, type FirebaseStorage } from 'firebase/storage';
import firebaseConfig from '../../firebase-applet-config.json';

const ENV_RENDER_DOMAIN = String(import.meta.env.VITE_RENDER_DOMAIN || '')
  .trim()
  .replace(/^https?:\/\//i, '')
  .split('/')[0]
  .split(':')[0]
  .toLowerCase();

const ENV_CUSTOM_AUTH_DOMAIN = String(import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || '')
  .trim()
  .replace(/^https?:\/\//i, '')
  .split('/')[0]
  .split(':')[0]
  .toLowerCase();

const ENV_APP_DOMAIN = String(import.meta.env.VITE_APP_DOMAIN || '')
  .trim()
  .replace(/^https?:\/\//i, '')
  .split('/')[0]
  .split(':')[0]
  .toLowerCase();

export const FIREBASE_DOMAIN_WHITELIST: readonly string[] = Array.from(
  new Set(
    [
      firebaseConfig.authDomain.toLowerCase(),
      `${firebaseConfig.projectId}.firebaseapp.com`.toLowerCase(),
      `${firebaseConfig.projectId}.web.app`.toLowerCase(),
      'localhost',
      '127.0.0.1',
      '.run.app',
      '.onrender.com',
      'sevensundayethiopia.onrender.com',
      'sevensunday.com',
      '.sevensunday.com',
      'sevensundayethiopia.com',
      '.sevensundayethiopia.com',
      ENV_RENDER_DOMAIN,
      ENV_CUSTOM_AUTH_DOMAIN,
      ENV_APP_DOMAIN,
    ].filter(Boolean)
  )
);

export function normalizeHostname(input: string): string {
  return String(input || '')
    .trim()
    .replace(/^https?:\/\//i, '')
    .split('/')[0]
    .split(':')[0]
    .toLowerCase();
}

export function isDomainWhitelisted(hostOrUrl: string): boolean {
  const host = normalizeHostname(hostOrUrl);
  if (!host) return false;
  return FIREBASE_DOMAIN_WHITELIST.some((entry) => {
    if (entry.startsWith('.')) {
      return host.endsWith(entry) && host.length > entry.length;
    }
    return host === entry;
  });
}

export function resolveAuthorizedAuthDomain(): string {
  const provisionedAuthDomain = normalizeHostname(firebaseConfig.authDomain);

  if (ENV_CUSTOM_AUTH_DOMAIN && isDomainWhitelisted(ENV_CUSTOM_AUTH_DOMAIN)) {
    return ENV_CUSTOM_AUTH_DOMAIN;
  }

  if (
    ENV_RENDER_DOMAIN &&
    import.meta.env.VITE_FIREBASE_USE_CUSTOM_AUTH_DOMAIN === 'true' &&
    isDomainWhitelisted(ENV_RENDER_DOMAIN)
  ) {
    return ENV_RENDER_DOMAIN;
  }

  return isDomainWhitelisted(provisionedAuthDomain)
    ? provisionedAuthDomain
    : `${firebaseConfig.projectId}.firebaseapp.com`;
}

export const resolvedFirebaseConfig = {
  ...firebaseConfig,
  authDomain: resolveAuthorizedAuthDomain(),
};

export const firebaseApp: FirebaseApp = getApps().length
  ? getApp()
  : initializeApp(resolvedFirebaseConfig);

function createFirestoreClient(app: FirebaseApp): Firestore {
  try {
    return initializeFirestore(
      app,
      {
        experimentalForceLongPolling: true,
        localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}

export const db: Firestore = createFirestoreClient(firebaseApp);
export const auth: Auth = getAuth(firebaseApp);
export const storage: FirebaseStorage = getStorage(firebaseApp);

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({
  prompt: 'select_account',
});

export function getFirebaseAuthorizedOriginStatus(): {
  currentOriginHost: string;
  originWhitelisted: boolean;
  configuredAuthDomain: string;
  renderDomain: string | null;
  projectId: string;
  firestoreDatabaseId: string;
  storageBucket: string;
  consoleAuthSettingsUrl: string;
} {
  const currentOriginHost =
    typeof window !== 'undefined' ? normalizeHostname(window.location.hostname) : '';
  return {
    currentOriginHost,
    originWhitelisted: currentOriginHost ? isDomainWhitelisted(currentOriginHost) : true,
    configuredAuthDomain: resolvedFirebaseConfig.authDomain,
    renderDomain: ENV_RENDER_DOMAIN || null,
    projectId: firebaseConfig.projectId,
    firestoreDatabaseId: firebaseConfig.firestoreDatabaseId,
    storageBucket: firebaseConfig.storageBucket,
    consoleAuthSettingsUrl: `https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/settings`,
  };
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

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export interface FirebaseConnectionProbeResult {
  reachable: boolean;
  offline: boolean;
  permissionDenied: boolean;
  lastError: string | null;
  checkedAt: string;
}

let lastProbeResult: FirebaseConnectionProbeResult = {
  reachable: false,
  offline: false,
  permissionDenied: false,
  lastError: null,
  checkedAt: new Date().toISOString(),
};

export function getLastConnectionProbe(): FirebaseConnectionProbeResult {
  return lastProbeResult;
}

export async function testConnection(force = false): Promise<boolean> {
  if (!force && lastProbeResult.reachable) return true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    lastProbeResult = {
      reachable: true,
      offline: false,
      permissionDenied: false,
      lastError: null,
      checkedAt: new Date().toISOString(),
    };
    return true;
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    const isOffline = msg.toLowerCase().includes('the client is offline');
    const isPermDenied = msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('insufficient');
    if (isOffline) {
      console.error('Please check your Firebase configuration (Firestore client is offline).');
    }
    lastProbeResult = {
      reachable: isPermDenied, // Backend reachable even when unauthenticated request hits security rules
      offline: isOffline,
      permissionDenied: isPermDenied,
      lastError: isPermDenied ? null : msg,
      checkedAt: new Date().toISOString(),
    };
    return !isOffline;
  }
}

export function subscribeFirebaseAuth(cb: (user: User | null) => void): () => void {
  return onAuthStateChanged(auth, cb);
}

export async function signInWithCorporateGooglePopup(): Promise<{
  credential: UserCredential;
  firebaseIdToken: string;
  googleOAuthIdToken: string | null;
  email: string | null;
}> {
  const originStatus = getFirebaseAuthorizedOriginStatus();
  if (originStatus.currentOriginHost && !originStatus.originWhitelisted) {
    throw new Error(
      `Host "${originStatus.currentOriginHost}" is not in the Firebase authorized domain whitelist. Add it to VITE_RENDER_DOMAIN and Firebase Console Authorized domains.`
    );
  }
  const credential = await signInWithPopup(auth, googleProvider);
  const firebaseIdToken = await credential.user.getIdToken();
  const oauthCred = GoogleAuthProvider.credentialFromResult(credential);
  return {
    credential,
    firebaseIdToken,
    googleOAuthIdToken: oauthCred?.idToken || null,
    email: credential.user.email,
  };
}

export async function signInWithFirebaseEmail(email: string, password: string): Promise<UserCredential> {
  return signInWithEmailAndPassword(auth, email.trim().toLowerCase(), password);
}

export async function signOutFirebase(): Promise<void> {
  try {
    await signOut(auth);
  } catch {
    // ignore sign-out errors
  }
}

export { firebaseConfig };
