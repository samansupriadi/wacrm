import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { MessageCircle } from 'lucide-react';

import { appName } from '@/lib/brand';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { checkRateLimit, getClientIp, RATE_LIMITS } from '@/lib/rate-limit';
import { SLUG_RE, type BioLink, type BioTheme } from '@/lib/social/bio';

// Public "link in bio" page. Counts a view per request (rate-limited per
// IP); link clicks go through /l/<slug>/go/<id> to be counted.
export const dynamic = 'force-dynamic';

interface BioRow {
  slug: string;
  title: string;
  bio: string;
  avatar_url: string | null;
  theme: BioTheme;
  links: BioLink[];
  whatsapp_number: string | null;
}

const load = cache(async (slug: string): Promise<BioRow | null> => {
  if (!SLUG_RE.test(slug)) return null;
  const { data } = await supabaseAdmin()
    .from('bio_pages')
    .select('slug, title, bio, avatar_url, theme, links, whatsapp_number')
    .eq('slug', slug)
    .eq('published', true)
    .maybeSingle();
  return (data as BioRow | null) ?? null;
});

const THEMES: Record<BioTheme, { bg: string; button: string; accent: string }> =
  {
    violet: {
      bg: 'from-violet-600 via-fuchsia-600 to-pink-500',
      button: 'bg-white/95 text-violet-900 hover:bg-white',
      accent: 'bg-violet-900 text-white',
    },
    emerald: {
      bg: 'from-emerald-600 via-teal-600 to-cyan-600',
      button: 'bg-white/95 text-emerald-900 hover:bg-white',
      accent: 'bg-emerald-950 text-white',
    },
    rose: {
      bg: 'from-rose-500 via-pink-500 to-orange-400',
      button: 'bg-white/95 text-rose-900 hover:bg-white',
      accent: 'bg-rose-950 text-white',
    },
    amber: {
      bg: 'from-amber-400 via-orange-500 to-red-500',
      button: 'bg-white/95 text-amber-950 hover:bg-white',
      accent: 'bg-stone-900 text-white',
    },
    slate: {
      bg: 'from-slate-900 via-slate-800 to-zinc-900',
      button: 'bg-white/10 text-white ring-1 ring-white/20 hover:bg-white/20',
      accent: 'bg-white text-slate-900',
    },
  };

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const page = await load((await params).slug);
  if (!page) return { title: 'Not found' };
  return {
    title: { absolute: page.title },
    description: page.bio || page.title,
    robots: { index: true, follow: false },
    openGraph: {
      title: page.title,
      description: page.bio || undefined,
      images: page.avatar_url ? [page.avatar_url] : undefined,
    },
  };
}

export default async function BioPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const page = await load(slug);
  if (!page) notFound();

  const ip = getClientIp(
    new Request('http://local', { headers: await headers() })
  );
  if (checkRateLimit(`bio-view:${ip}:${slug}`, RATE_LIMITS.bioHit).success) {
    await supabaseAdmin()
      .rpc('bio_page_hit', { p_slug: slug, p_target: null })
      .then(
        () => undefined,
        () => undefined
      );
  }

  const theme = THEMES[page.theme] ?? THEMES.violet;
  const go = (id: string) => `/l/${page.slug}/go/${encodeURIComponent(id)}`;

  return (
    <main
      className={`min-h-dvh bg-gradient-to-br ${theme.bg} px-4 py-12 text-white`}
    >
      <div className="mx-auto flex max-w-md flex-col items-center gap-6">
        {page.avatar_url ? (
          // eslint-disable-next-line @next/next/no-img-element -- arbitrary user host
          <img
            src={page.avatar_url}
            alt=""
            className="size-24 rounded-full object-cover shadow-lg ring-4 ring-white/40"
          />
        ) : (
          <div className="flex size-24 items-center justify-center rounded-full bg-white/20 text-3xl font-bold ring-4 ring-white/40">
            {page.title.slice(0, 1).toUpperCase()}
          </div>
        )}
        <div className="text-center">
          <h1 className="text-2xl font-bold drop-shadow-sm">{page.title}</h1>
          {page.bio && (
            <p className="mt-2 text-sm whitespace-pre-line text-white/90">
              {page.bio}
            </p>
          )}
        </div>

        <ul className="flex w-full flex-col gap-3">
          {page.whatsapp_number && (
            <li>
              <a
                href={go('whatsapp')}
                rel="nofollow noopener"
                className={`flex w-full items-center justify-center gap-2 rounded-xl px-5 py-3.5 text-center font-semibold shadow-md transition ${theme.accent}`}
              >
                <MessageCircle className="size-5" /> WhatsApp
              </a>
            </li>
          )}
          {(page.links ?? []).map((l) => (
            <li key={l.id}>
              <a
                href={go(l.id)}
                rel="nofollow noopener"
                className={`block w-full rounded-xl px-5 py-3.5 text-center font-medium shadow-md transition ${theme.button}`}
              >
                {l.title}
              </a>
            </li>
          ))}
        </ul>

        <p className="pt-6 text-xs text-white/70">{appName()}</p>
      </div>
    </main>
  );
}
