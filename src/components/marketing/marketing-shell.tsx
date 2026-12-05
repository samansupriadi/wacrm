import Link from 'next/link';
import type { ReactNode } from 'react';
import { getTranslations } from 'next-intl/server';
import { MessageSquare } from 'lucide-react';

import { appName, supportEmail } from '@/lib/brand';
import { ReferralCapture } from './referral-capture';

/** Header + footer for the public pages (landing, pricing). */
export async function MarketingShell({ children }: { children: ReactNode }) {
  const t = await getTranslations('Landing.nav');
  const name = appName();
  const email = supportEmail();

  return (
    <div className="bg-background text-foreground min-h-screen">
      <ReferralCapture />
      <header className="border-border bg-background/80 sticky top-0 z-20 border-b backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4">
          <Link href="/" className="flex items-center gap-2">
            <span className="bg-primary text-primary-foreground flex size-8 items-center justify-center rounded-lg">
              <MessageSquare className="size-4" />
            </span>
            <span className="font-semibold">{name}</span>
          </Link>
          <nav className="flex items-center gap-1 text-sm sm:gap-3">
            <Link
              href="/pricing"
              className="text-muted-foreground hover:text-foreground rounded-md px-2 py-1.5"
            >
              {t('pricing')}
            </Link>
            <Link
              href="/login"
              className="text-muted-foreground hover:text-foreground rounded-md px-2 py-1.5"
            >
              {t('login')}
            </Link>
            <Link
              href="/signup"
              className="bg-primary text-primary-foreground hover:bg-primary/90 rounded-lg px-3 py-1.5 font-medium"
            >
              {t('signup')}
            </Link>
          </nav>
        </div>
      </header>
      <main>{children}</main>
      <footer className="border-border border-t">
        <div className="text-muted-foreground mx-auto flex max-w-6xl flex-col gap-2 px-4 py-8 text-sm sm:flex-row sm:justify-between">
          <p>
            © {new Date().getFullYear()} {name}. {t('rights')}
          </p>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            <Link href="/terms" className="hover:text-foreground">
              {t('terms')}
            </Link>
            <Link href="/privacy" className="hover:text-foreground">
              {t('privacy')}
            </Link>
          </div>
          {email && (
            <a href={`mailto:${email}`} className="hover:text-foreground">
              {email}
            </a>
          )}
        </div>
      </footer>
    </div>
  );
}
