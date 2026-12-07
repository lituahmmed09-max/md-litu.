import { initializeApp } from 'firebase/app';
import { getAuth, signOut as firebaseSignOut } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

const EXPLICIT_SIGNOUT_KEY = 'rwin_explicit_signout';
const EXPECTED_EMAIL_KEY = 'rwin_expected_login_email';
const PENDING_AUTH_ERROR_KEY = 'rwin_pending_auth_error';

export function markExplicitSignOut(): void {
  try {
    localStorage.setItem(EXPLICIT_SIGNOUT_KEY, '1');
    sessionStorage.setItem(EXPLICIT_SIGNOUT_KEY, '1');
  } catch {
    // ignore storage restriction
  }
}

export function clearExplicitSignOut(): void {
  try {
    localStorage.removeItem(EXPLICIT_SIGNOUT_KEY);
    sessionStorage.removeItem(EXPLICIT_SIGNOUT_KEY);
  } catch {
    // ignore storage restriction
  }
}

export function isExplicitSignOutMarked(): boolean {
  try {
    return (
      localStorage.getItem(EXPLICIT_SIGNOUT_KEY) === '1' ||
      sessionStorage.getItem(EXPLICIT_SIGNOUT_KEY) === '1'
    );
  } catch {
    return false;
  }
}

export function setPendingExpectedEmail(email: string): void {
  try {
    const clean = email.trim().toLowerCase();
    if (clean) {
      sessionStorage.setItem(EXPECTED_EMAIL_KEY, clean);
    } else {
      sessionStorage.removeItem(EXPECTED_EMAIL_KEY);
    }
  } catch {
    // ignore
  }
}

export function getPendingExpectedEmail(): string {
  try {
    return (sessionStorage.getItem(EXPECTED_EMAIL_KEY) || '').trim().toLowerCase();
  } catch {
    return '';
  }
}

export function clearPendingExpectedEmail(): void {
  try {
    sessionStorage.removeItem(EXPECTED_EMAIL_KEY);
  } catch {
    // ignore
  }
}

export function setPendingAuthError(msg: string): void {
  try {
    if (msg) sessionStorage.setItem(PENDING_AUTH_ERROR_KEY, msg);
    else sessionStorage.removeItem(PENDING_AUTH_ERROR_KEY);
  } catch {
    // ignore
  }
}

export function consumePendingAuthError(): string {
  try {
    const msg = sessionStorage.getItem(PENDING_AUTH_ERROR_KEY) || '';
    sessionStorage.removeItem(PENDING_AUTH_ERROR_KEY);
    return msg;
  } catch {
    return '';
  }
}

export async function performExplicitSignOut(): Promise<void> {
  clearPendingExpectedEmail();
  markExplicitSignOut();
  await firebaseSignOut(auth);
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

export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
    return false;
  }
}

void testConnection();
