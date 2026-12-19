import { useEffect, useState } from 'react';
import { doc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';

export interface SocialLinksConfig {
  tiktokUrl: string;
  facebookUrl: string;
  instagramUrl: string;
  updatedBy?: string;
  updatedAt?: unknown;
}

export interface SocialLinksState extends SocialLinksConfig {
  isLoading: boolean;
}

export const DEFAULT_SOCIAL_LINKS: SocialLinksConfig = {
  tiktokUrl: '',
  facebookUrl: '',
  instagramUrl: '',
};

/**
 * Validates and normalizes an external social media URL.
 * Allows empty string (clearing the link) or safe http(s) URLs up to 240 chars.
 * Blocks dangerous schemes like javascript:, data:, vbscript:, etc.
 */
export function sanitizeSocialUrl(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (/^(javascript|data|vbscript|file):/i.test(trimmed)) return '';

  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withProtocol);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    if (!parsed.hostname || !parsed.hostname.includes('.')) return '';
    return parsed.toString().slice(0, 240);
  } catch {
    return '';
  }
}

type SocialLinksListener = (state: SocialLinksState) => void;

let sharedSocialState: SocialLinksState = {
  ...DEFAULT_SOCIAL_LINKS,
  isLoading: true,
};
const socialListeners = new Set<SocialLinksListener>();
let sharedSocialUnsub: (() => void) | null = null;

function notifySocialListeners() {
  for (const listener of socialListeners) {
    listener(sharedSocialState);
  }
}

function ensureSharedSocialSubscription() {
  if (sharedSocialUnsub) return;
  sharedSocialUnsub = onSnapshot(
    doc(db, 'storeSettings', 'social_links'),
    (snap) => {
      if (snap.exists()) {
        const data = snap.data() as Partial<SocialLinksConfig>;
        sharedSocialState = {
          tiktokUrl: sanitizeSocialUrl(typeof data.tiktokUrl === 'string' ? data.tiktokUrl : ''),
          facebookUrl: sanitizeSocialUrl(typeof data.facebookUrl === 'string' ? data.facebookUrl : ''),
          instagramUrl: sanitizeSocialUrl(typeof data.instagramUrl === 'string' ? data.instagramUrl : ''),
          updatedBy: typeof data.updatedBy === 'string' ? data.updatedBy : undefined,
          updatedAt: data.updatedAt,
          isLoading: false,
        };
      } else {
        sharedSocialState = {
          ...DEFAULT_SOCIAL_LINKS,
          isLoading: false,
        };
      }
      notifySocialListeners();
    },
    () => {
      sharedSocialState = {
        ...sharedSocialState,
        isLoading: false,
      };
      notifySocialListeners();
    }
  );
}

/**
 * Shared singleton Firestore listener for `storeSettings/social_links`.
 */
export function useSocialLinks(): SocialLinksState {
  const [state, setState] = useState<SocialLinksState>(sharedSocialState);

  useEffect(() => {
    socialListeners.add(setState);
    ensureSharedSocialSubscription();
    setState(sharedSocialState);

    return () => {
      socialListeners.delete(setState);
      if (socialListeners.size === 0 && sharedSocialUnsub) {
        sharedSocialUnsub();
        sharedSocialUnsub = null;
      }
    };
  }, []);

  return state;
}

export async function saveSocialLinks(params: {
  tiktokUrl: string;
  facebookUrl: string;
  instagramUrl: string;
  updatedBy: string;
}): Promise<SocialLinksConfig> {
  const cleanTiktok = sanitizeSocialUrl(params.tiktokUrl);
  const cleanFacebook = sanitizeSocialUrl(params.facebookUrl);
  const cleanInstagram = sanitizeSocialUrl(params.instagramUrl);
  const cleanUpdatedBy = (params.updatedBy || 'المالك').trim().slice(0, 120) || 'المالك';

  try {
    await setDoc(doc(db, 'storeSettings', 'social_links'), {
      tiktokUrl: cleanTiktok,
      facebookUrl: cleanFacebook,
      instagramUrl: cleanInstagram,
      updatedBy: cleanUpdatedBy,
      updatedAt: serverTimestamp(),
    });
    return {
      tiktokUrl: cleanTiktok,
      facebookUrl: cleanFacebook,
      instagramUrl: cleanInstagram,
      updatedBy: cleanUpdatedBy,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'storeSettings/social_links');
    throw err;
  }
}
