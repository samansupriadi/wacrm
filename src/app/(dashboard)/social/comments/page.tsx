import { Suspense } from 'react';

import { SocialComments } from '@/components/social/social-comments';

export default function SocialCommentsPage() {
  return (
    <Suspense>
      <SocialComments />
    </Suspense>
  );
}
