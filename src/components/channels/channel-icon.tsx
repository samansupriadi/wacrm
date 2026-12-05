import { Camera, MessageCircle, MessageSquareText } from 'lucide-react';

import { cn } from '@/lib/utils';

export type ConversationChannel = 'whatsapp' | 'instagram' | 'messenger';

const STYLE: Record<
  ConversationChannel,
  { icon: typeof Camera; className: string }
> = {
  whatsapp: { icon: MessageCircle, className: 'text-emerald-500' },
  instagram: { icon: Camera, className: 'text-pink-500' },
  messenger: { icon: MessageSquareText, className: 'text-sky-500' },
};

/** Small, generic per-channel glyph (no third-party logos). */
export function ChannelIcon({
  channel,
  className,
  label,
}: {
  channel: ConversationChannel | null | undefined;
  className?: string;
  /** Accessible name; omit when decorative. */
  label?: string;
}) {
  const s = STYLE[channel ?? 'whatsapp'] ?? STYLE.whatsapp;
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
