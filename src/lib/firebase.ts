import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  browserSessionPersistence,
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  indexedDBLocalPersistence,
  setPersistence,
  signInWithPopup,
  signInWithRedirect,
  UserCredential,
} from 'firebase/auth';
import {
  doc,
  enableNetwork,
  Firestore,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  memoryLocalCache,
} from 'firebase/firestore';
import { FirebaseStorage, getStorage } from 'firebase/storage';
import firebaseConfig from '../../firebase-applet-config.json';
import { getAutoLoginEnabled } from '../utils/biometricAuth';

const EXPIRED_SYNCED_FIREBASE_WEB_KEY = 'AIzaSyAtzSW-_fSubAyNP0YqEElR80Ro12So118';
const ACTIVE_FIREBASE_WEB_KEY = 'AIzaSyCBLaqzusr2rJwpsnu4I2fBHawiUV0s6BU';

const effectiveFirebaseConfig = {
  ...firebaseConfig,
  apiKey:
    (import.meta.env.VITE_FIREBASE_API_KEY as string | undefined)?.trim() ||
    (firebaseConfig.projectId === 'fresh-memory-6klwk' &&
    firebaseConfig.apiKey === EXPIRED_SYNCED_FIREBASE_WEB_KEY
      ? ACTIVE_FIREBASE_WEB_KEY
      : firebaseConfig.apiKey),
};

const app = initializeApp(effectiveFirebaseConfig);

// CRITICAL: Pass firebaseConfig.firestoreDatabaseId so queries target the provisioned database.
// Force HTTP long-polling (experimentalForceLongPolling) + memoryLocalCache() so buffering proxies,
// mobile ISPs, and sandboxed preview iframes never stall WebChannel streaming for 10+ seconds
// or trigger false "Could not reach Cloud Firestore backend" offline errors.
function createFirestoreInstance(): Firestore {
  try {
    return initializeFirestore(
      app,
      {
        experimentalForceLongPolling: true,
        experimentalLongPollingOptions: { timeoutSeconds: 15 },
        localCache: memoryLocalCache(),
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}

export const db = createFirestoreInstance();
export const auth = getAuth(app);
auth.languageCode = 'ar';
export const storage: FirebaseStorage | null = (() => {
  try {
    return firebaseConfig.storageBucket ? getStorage(app) : null;
  } catch {
    return null;
  }
})();

export async function applyAuthPersistence(rememberMe: boolean): Promise<void> {
  try {
    if (rememberMe) {
      try {
        await setPersistence(auth, indexedDBLocalPersistence);
      } catch {
        await setPersistence(auth, browserLocalPersistence);
      }
    } else {
      await setPersistence(auth, browserSessionPersistence);
    }
  } catch {
    // Fallback gracefully if storage persistence is restricted by browser privacy mode
  }
}

// Default Firebase Web persistence is already local (IndexedDB/localStorage).
// Only override on startup if the user explicitly turned off auto-login.
if (!getAutoLoginEnabled()) {
  void applyAuthPersistence(false);
}

export const googleProvider = new GoogleAuthProvider();
googleProvider.addScope('email');
googleProvider.addScope('profile');
googleProvider.setCustomParameters({ prompt: 'select_account' });

function isInCrossOriginIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

function createGoogleProvider(loginHintEmail?: string): GoogleAuthProvider {
  if (!loginHintEmail) return googleProvider;
  const provider = new GoogleAuthProvider();
  provider.addScope('email');
  provider.addScope('profile');
  provider.setCustomParameters({
    login_hint: loginHintEmail,
    prompt: 'select_account',
  });
  return provider;
}

/**
 * Initiates Google Sign-In synchronously inside the click gesture (NO prior awaits!)
 * so Safari, mobile Chrome, and popup blockers never reject window.open().
 * Prefers signInWithPopup (required inside preview iframes), and automatically falls back
 * to signInWithRedirect ONLY on top-level windows when popups are blocked or unsupported.
 */
export async function signInWithGoogleSmart(
  loginHintEmail?: string
): Promise<UserCredential | null> {
  const provider = createGoogleProvider(loginHintEmail);
  try {
    return await signInWithPopup(auth, provider);
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    const shouldFallbackToRedirect =
      (code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment') &&
      !isInCrossOriginIframe();

    if (shouldFallbackToRedirect) {
      await signInWithRedirect(auth, provider);
      return null;
    }
    throw err;
  }
}

let cachedRedirectResultPromise: Promise<UserCredential | null> | null = null;

/**
 * Resolves any pending signInWithRedirect result once per page load.
 */
export function consumeGoogleRedirectResult(): Promise<UserCredential | null> {
  if (!cachedRedirectResultPromise) {
    cachedRedirectResultPromise = getRedirectResult(auth).catch((err) => {
      cachedRedirectResultPromise = null;
      throw err;
    });
  }
  return cachedRedirectResultPromise;
}

export function mapFirebaseAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  const host = typeof window !== 'undefined' ? window.location.hostname : '';
  if (code.includes('api-key-expired')) {
    return 'انتهت صلاحية مفتاح ربط Firebase (API Key) في المشروع. يرجى تجديد المفتاح من Google Cloud Console > APIs & Services > Credentials ثم تحديثه في إعدادات التطبيق.';
  }
  switch (code) {
    case 'auth/invalid-email':
      return 'صيغة البريد الإلكتروني غير صحيحة. يرجى التحقق منها.';
    case 'auth/user-not-found':
      return 'لا يوجد حساب مسجل بهذا البريد الإلكتروني. يمكنك إنشاء حساب جديد.';
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'البريد الإلكتروني أو كلمة السر غير صحيحة. يمكنك استخدام «نسيت كلمة السر؟» لاسترجاع حسابك.';
    case 'auth/email-already-in-use':
      return 'هذا البريد الإلكتروني مسجل مسبقاً. يرجى تسجيل الدخول أو استرجاع كلمة السر.';
    case 'auth/account-exists-with-different-credential':
      return 'يوجد حساب مسجل مسبقاً بنفس البريد الإلكتروني بطريقة دخول أخرى (البريد وكلمة السر). يرجى تسجيل الدخول بالبريد وكلمة السر.';
    case 'auth/weak-password':
      return 'كلمة السر ضعيفة — يجب أن تتكون من 6 أحرف أو أرقام على الأقل.';
    case 'auth/too-many-requests':
      return 'تم إجراء محاولات كثيرة متتالية. يرجى الانتظار قليلاً ثم المحاولة مرة أخرى.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'تم إغلاق نافذة تسجيل الدخول بجوجل قبل إتمام العملية. اضغط مرة أخرى لإكمال الدخول.';
    case 'auth/popup-blocked':
      return 'المتصفح حظر نافذة تسجيل الدخول المنبثقة. يرجى السماح بالنوافذ المنبثقة لهذا الموقع أو فتحه في متصفح Chrome/Safari والمحاولة مجدداً.';
    case 'auth/unauthorized-domain':
      return host
        ? `هذا النطاق (${host}) غير مُضاف بعد ضمن النطاقات المصرح بها (Authorized domains) في Firebase Authentication. يرجى إضافته من لوحة Firebase Console > Authentication > Settings > Authorized domains.`
        : 'هذا النطاق غير مصرح به في إعدادات Firebase Authentication (Authorized domains).';
    case 'auth/operation-not-allowed':
      return 'التسجيل بالبريد الإلكتروني وكلمة السر غير مفعّل حالياً في إعدادات Firebase Authentication — يمكنك إنشاء حسابك فوراً عبر «حساب Google»، أو تفعيل مزود (Email/Password) من لوحة Firebase Console > Authentication > Sign-in method.';
    case 'auth/operation-not-supported-in-this-environment':
    case 'auth/web-storage-unsupported':
      return 'المتصفح الحالي يقيّد التخزين المؤقت أو النوافذ المنبثقة (مثل وضع التصفح الخفي أو متصفح داخلي). يرجى الفتح في متصفح Chrome أو Safari وتفعيل ملفات تعريف الارتباط.';
    case 'auth/user-disabled':
      return 'تم تعطيل هذا الحساب. يرجى التواصل مع إدارة منصة سند.';
    case 'auth/invalid-phone-number':
      return 'رقم الهاتف غير صحيح. يرجى إدخاله بصيغة صحيحة مثل 010xxxxxxxx أو +2010xxxxxxxx.';
    case 'auth/invalid-verification-code':
      return 'كود التحقق غير صحيح. يرجى مراجعة الرسالة النصية وإعادة المحاولة.';
    case 'auth/code-expired':
      return 'انتهت صلاحية كود التحقق. يرجى طلب إرسال رسالة جديدة.';
    case 'auth/missing-phone-number':
      return 'يرجى إدخال رقم الهاتف أولاً.';
    case 'auth/quota-exceeded':
      return 'تم الوصول للحد اليومي لرسائل التحقق SMS. يرجى استخدام الاسترجاع بالبريد الإلكتروني أو المحاولة لاحقاً.';
    case 'auth/captcha-check-failed':
      return 'تعذر التحقق الأمني (reCAPTCHA). يرجى إعادة المحاولة.';
    case 'auth/network-request-failed':
      return 'تعذر الاتصال بالإنترنت. يرجى التحقق من الشبكة والمحاولة مرة أخرى.';
    case 'auth/internal-error':
      return 'حدث خطأ داخلي مؤقت أثناء الاتصال بخدمة جوجل. يرجى إعادة المحاولة أو فتح التطبيق في متصفح خارجي.';
    default:
      return code
        ? `تعذر إتمام تسجيل الدخول حالياً (${code}). يرجى المحاولة مرة أخرى.`
        : 'تعذر إتمام العملية حالياً. يرجى التحقق من البيانات والمحاولة مرة أخرى.';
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

function isTransientOfflineError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = (error as { code?: unknown }).code;
  const msg = (error as { message?: unknown }).message;
  if (code === 'unavailable' || code === 'deadline-exceeded') return true;
  if (
    typeof msg === 'string' &&
    (msg.includes('client is offline') ||
      msg.includes('Could not reach Cloud Firestore backend') ||
      msg.includes('code=unavailable'))
  ) {
    return true;
  }
  return false;
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): void {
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

  // For transient network hiccups during reads/listeners, allow Firestore's built-in
  // offline cache & automatic reconnection to recover without crashing the UI.
  if (
    isTransientOfflineError(error) &&
    (operationType === OperationType.GET || operationType === OperationType.LIST)
  ) {
    console.warn('Firestore transient offline read (auto-recovering): ', JSON.stringify(errInfo));
    return;
  }

  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    void enableNetwork(db).catch(() => {});
  });
}

async function testConnection(retryAttempt = 0): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    if (typeof window !== 'undefined') {
      window.addEventListener(
        'online',
        () => {
          void enableNetwork(db)
            .catch(() => {})
            .finally(() => {
              void testConnection(0);
            });
        },
        { once: true }
      );
    }
    return;
  }

  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
    document.addEventListener(
      'visibilitychange',
      () => {
        if (document.visibilityState === 'visible') {
          void testConnection(0);
        }
      },
      { once: true }
    );
    return;
  }

  try {
    await auth.authStateReady();
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (isTransientOfflineError(error)) {
      if (retryAttempt < 2) {
        const delayMs = retryAttempt === 0 ? 2500 : 4500;
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        await enableNetwork(db).catch(() => {});
        return testConnection(retryAttempt + 1);
      }
      if (error instanceof Error && error.message.includes('the client is offline')) {
        console.error('Please check your Firebase configuration.');
      }
    }
  }
}

void testConnection();
