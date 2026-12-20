'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';

const TABS = [
  { href: '/reports/campaigns', key: 'campaigns' },
  { href: '/reports/sla', key: 'sla' },
  { href: '/reports/csat', key: 'csat' },
  { href: '/reports/exports', key: 'exports' },
] as const;

export default function ReportsLayout({ children }: { children: React.ReactNode }) {
  const t = useTranslations('Reports');
  const pathname = usePathname();

  const current = TABS.find((tab) => pathname.startsWith(tab.href));

  return (
    <div className="mx-auto max-w-[1440px] space-y-6">
      {/* The module panel lists the report pages on desktop; the page
          title names the one that's open. */}
      <h1 className="text-2xl font-semibold tracking-tight text-foreground">
        {current ? t(`tabs.${current.key}`) : t('title')}
      </h1>
      <nav className="-mb-px flex gap-1 overflow-x-auto border-b border-border lg:hidden" aria-label={t('title')}>
        {TABS.map((tab) => {
          const active = pathname.startsWith(tab.href);
          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition-colors',
                active
                  ? 'border-primary text-foreground'
                  : 'border-transparent text-muted-foreground hover:text-foreground',
              )}
            >
              {t(`tabs.${tab.key}`)}
            </Link>
          );
        })}
      </nav>
      {children}
    </div>
  );
}
