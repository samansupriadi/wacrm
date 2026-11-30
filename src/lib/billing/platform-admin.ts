// ============================================================
// Platform-admin (SaaS operator) guard for /api/admin/*.
//
// The operator is identified by email (PLATFORM_ADMIN_EMAILS) and must
// have a CONFIRMED email — otherwise anyone could sign up with the
// operator's address on an instance where confirmation is off and
// inherit the panel before the real operator registers.
// ============================================================

import { createClient } from '@/lib/supabase/server';
import { ForbiddenError, UnauthorizedError } from '@/lib/auth/account';
import { isPlatformAdminEmail } from './server';

export interface PlatformAdminContext {
  userId: string;
  email: string;
}

export async function requirePlatformAdmin(): Promise<PlatformAdminContext> {
  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) throw new UnauthorizedError();
  if (
    !user.email ||
    !user.email_confirmed_at ||
    !isPlatformAdminEmail(user.email)
  ) {
    throw new ForbiddenError();
  }
  return { userId: user.id, email: user.email };
}

/** Non-throwing variant for UI hints (sidebar link). */
export async function currentUserIsPlatformAdmin(): Promise<boolean> {
  try {
    await requirePlatformAdmin();
    return true;
  } catch {
    return false;
  }
}
