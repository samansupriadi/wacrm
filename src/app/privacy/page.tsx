import type { Metadata } from 'next';
import { getLocale } from 'next-intl/server';

import { LegalPage } from '@/components/marketing/legal-page';
import { getLegalDoc } from '@/components/marketing/legal-content';

// Company details / effective date come from runtime env.
export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const doc = getLegalDoc('privacy', await getLocale());
  return { title: doc.title, robots: { index: true, follow: true } };
}

export default function Page() {
  return <LegalPage kind="privacy" />;
}
