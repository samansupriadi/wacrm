import Link from 'next/link';
import { getLocale, getTranslations } from 'next-intl/server';

import { appName } from '@/lib/brand';
import { MarketingShell } from './marketing-shell';
import { fill, getLegalDoc, legalVars } from './legal-content';

/** Server-rendered Terms / Privacy page with a table of contents. */
export async function LegalPage({ kind }: { kind: 'terms' | 'privacy' }) {
  const locale = await getLocale();
  const t = await getTranslations('Legal');
  const doc = getLegalDoc(kind, locale);
  const vars = legalVars(appName());
  const effective = process.env.LEGAL_EFFECTIVE_DATE?.trim();

  return (
    <MarketingShell>
      <article className="mx-auto max-w-3xl px-4 py-14">
        <h1 className="text-3xl font-bold">{doc.title}</h1>
        {effective && (
          <p className="text-muted-foreground mt-2 text-sm">
            {t('effective', { date: effective })}
          </p>
        )}
        <p className="text-muted-foreground mt-6 leading-relaxed">
          {fill(doc.intro, vars)}
        </p>

        <nav
          aria-label={t('contents')}
          className="border-border bg-card mt-8 rounded-lg border p-4"
        >
          <p className="mb-2 text-sm font-semibold">{t('contents')}</p>
          <ol className="text-muted-foreground grid gap-1 text-sm sm:grid-cols-2">
            {doc.sections.map((s) => (
              <li key={s.id}>
                <a href={`#${s.id}`} className="hover:text-foreground">
                  {s.title}
                </a>
              </li>
            ))}
          </ol>
        </nav>

        {doc.sections.map((s) => (
          <section key={s.id} id={s.id} className="mt-10 scroll-mt-20">
            <h2 className="text-xl font-semibold">{s.title}</h2>
            {s.paragraphs.map((p, i) => (
              <p key={i} className="text-muted-foreground mt-3 leading-relaxed">
                {fill(p, vars)}
              </p>
            ))}
          </section>
        ))}

        <p className="text-muted-foreground mt-12 text-sm">
          <Link
            href={kind === 'terms' ? '/privacy' : '/terms'}
            className="text-primary hover:underline"
          >
            {kind === 'terms' ? t('seePrivacy') : t('seeTerms')}
          </Link>
        </p>
      </article>
    </MarketingShell>
  );
}
