import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

import { getPublicPricing } from '@/lib/billing/public';
import { MarketingShell } from '@/components/marketing/marketing-shell';
import { PricingGrid } from '@/components/marketing/pricing-grid';

// Prices change from the admin panel; always read them fresh.
export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('Landing.pricing');
  return {
    title: t('title'),
    description: t('subtitle'),
    robots: { index: true, follow: true },
  };
}

export default async function PricingPage() {
  const t = await getTranslations('Landing.pricing');
  const pricing = await getPublicPricing();

  return (
    <MarketingShell>
      <section className="mx-auto max-w-6xl px-4 py-16">
        <h1 className="text-center text-3xl font-bold">{t('title')}</h1>
        <p className="text-muted-foreground mx-auto mt-2 mb-10 max-w-2xl text-center">
          {t('subtitle')}
        </p>
        {pricing.plans.length > 0 ? (
          <PricingGrid {...pricing} />
        ) : (
          <p className="text-muted-foreground text-center">
            {t('unavailable')}
          </p>
        )}
        <div className="mx-auto mt-12 max-w-3xl space-y-4">
          <h2 className="text-xl font-semibold">{t('faqTitle')}</h2>
          {(['payment', 'trial', 'limits', 'whatsapp'] as const).map((k) => (
            <div
              key={k}
              className="border-border bg-card rounded-lg border p-4"
            >
              <h3 className="font-medium">{t(`faq.${k}.q`)}</h3>
              <p className="text-muted-foreground mt-1 text-sm">
                {t(`faq.${k}.a`)}
              </p>
            </div>
          ))}
        </div>
      </section>
    </MarketingShell>
  );
}
