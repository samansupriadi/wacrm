'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import {
  BarChart3,
  Bot,
  CalendarDays,
  Link2,
  MessageCircle,
  Newspaper,
} from 'lucide-react';

import { cn } from '@/lib/utils';

const ITEMS = [
  { href: '/social', key: 'posts', icon: CalendarDays },
  { href: '/social/feed', key: 'feed', icon: Newspaper },
  { href: '/social/comments', key: 'comments', icon: MessageCircle },
  { href: '/social/rules', key: 'rules', icon: Bot },
  { href: '/social/analytics', key: 'analytics', icon: BarChart3 },
  { href: '/social/link', key: 'link', icon: Link2 },
] as const;

/** Section tabs shared by every page under /social. */
export function SocialNav() {
  const t = useTranslations('Social.nav');
  const pathname = usePathname();
  return (
    <nav className="border-border flex gap-1 overflow-x-auto border-b">
      {ITEMS.map(({ href, key, icon: Icon }) => {
        const active =
          href === '/social' ? pathname === href : pathname.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? 'page' : undefined}
            className={cn(
              '-mb-px flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-medium transition-colors',
              active
                ? 'border-primary text-foreground'
                : 'text-muted-foreground hover:text-foreground border-transparent'
            )}
          >
            <Icon className="size-4" /> {t(key)}
          </Link>
        );
      })}
    </nav>
  );
}
