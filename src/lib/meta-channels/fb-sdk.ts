'use client';

// Facebook JS SDK loader shared by WhatsApp Embedded Signup and the
// Instagram/Messenger connect flow. Loads once, initialises with
// NEXT_PUBLIC_META_APP_ID (inlined at build time).

export const FB_APP_ID = process.env.NEXT_PUBLIC_META_APP_ID ?? '';
const SDK_SRC = 'https://connect.facebook.net/en_US/sdk.js';

export interface FbLoginResponse {
  authResponse?: { code?: string; accessToken?: string } | null;
  status?: string;
}
export interface FbSdk {
  init: (opts: Record<string, unknown>) => void;
  login: (
    cb: (r: FbLoginResponse) => void,
    opts: Record<string, unknown>
  ) => void;
}
declare global {
  interface Window {
    FB?: FbSdk;
    fbAsyncInit?: () => void;
  }
}

let pending: Promise<FbSdk> | null = null;

export function loadFacebookSdk(): Promise<FbSdk> {
  if (window.FB) return Promise.resolve(window.FB);
  if (pending) return pending;
  pending = new Promise<FbSdk>((resolve, reject) => {
    window.fbAsyncInit = () => {
      if (!window.FB) return reject(new Error('FB SDK missing'));
      window.FB.init({
        appId: FB_APP_ID,
        autoLogAppEvents: true,
        xfbml: false,
        version: 'v21.0',
      });
      resolve(window.FB);
    };
    if (!document.querySelector(`script[src="${SDK_SRC}"]`)) {
      const s = document.createElement('script');
      s.src = SDK_SRC;
      s.async = true;
      s.defer = true;
      s.crossOrigin = 'anonymous';
      s.onerror = () => {
        pending = null;
        reject(new Error('FB SDK failed to load'));
      };
      document.body.appendChild(s);
    }
  });
  return pending;
}
