'use client';

import { useEffect } from 'react';

import { normalizeReferralCode, rememberReferral } from '@/lib/referral';

/** Stores ?ref=CODE from any public page in a first-touch cookie. */
export function ReferralCapture() {
  useEffect(() => {
    const code = normalizeReferralCode(
      new URLSearchParams(window.location.search).get('ref')
    );
    if (code) rememberReferral(code);
  }, []);
  return null;
}
