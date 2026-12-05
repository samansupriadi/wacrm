import { Camera, Megaphone, Send } from 'lucide-react';

import { cn } from '@/lib/utils';
import type { SocialPlatform } from '@/lib/social/types';

const STYLE: Record<
  SocialPlatform,
  { icon: typeof Camera; className: string }
> = {
  facebook: { icon: Megaphone, className: 'text-blue-600' },
  instagram: { icon: Camera, className: 'text-pink-500' },
  telegram: { icon: Send, className: 'text-sky-500' },
};

/** Generic per-platform glyph (no third-party logos). */
export function PlatformIcon({
  platform,
  className,
  label,
}: {
  platform: SocialPlatform;
  className?: string;
  label?: string;
}) {
  const s = STYLE[platform];
  const Icon = s.icon;
  return (
    <Icon
      className={cn('size-3.5 shrink-0', s.className, className)}
      aria-hidden={label ? undefined : true}
      aria-label={label}
      role={label ? 'img' : undefined}
    />
  );
}
