import { Suspense } from 'react';

import { SocialRules } from '@/components/social/social-rules';

export default function SocialRulesPage() {
  return (
    <Suspense>
      <SocialRules />
    </Suspense>
  );
}
