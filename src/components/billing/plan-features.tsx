'use client';

import { useTranslations } from 'next-intl';
import { Check, X } from 'lucide-react';

import type { Plan } from '@/lib/billing/plans';
import { cn } from '@/lib/utils';

/** Bullet list of what a plan includes — shared by Settings and /pricing. */
export function PlanFeatures({
  plan,
  className,
}: {
  plan: Plan;
  className?: string;
}) {
  const t = useTranslations('Billing.features');
  const fmt = (n: number) => new Intl.NumberFormat('id-ID').format(n);

  const items: { ok: boolean; text: string }[] = [
    {
      ok: true,
      text:
        plan.max_members === null
          ? t('membersUnlimited')
          : t('members', { count: plan.max_members }),
    },
    {
      ok: true,
      text:
        plan.max_contacts === null
          ? t('contactsUnlimited')
          : t('contacts', {
              count: plan.max_contacts,
              formatted: fmt(plan.max_contacts),
            }),
    },
    {
      ok: plan.max_broadcasts_per_month !== 0,
      text:
        plan.max_broadcasts_per_month === null
          ? t('broadcastsUnlimited')
          : t('broadcasts', { count: plan.max_broadcasts_per_month }),
    },
    { ok: true, text: t('inbox') },
    { ok: true, text: t('automations') },
    { ok: plan.ai_enabled, text: t('ai') },
    { ok: plan.api_enabled, text: t('api') },
  ];

  return (
    <ul className={cn('space-y-1.5 text-sm', className)}>
      {items.map((it) => (
        <li key={it.text} className="flex items-start gap-2">
          {it.ok ? (
            <Check className="text-primary mt-0.5 size-4 shrink-0" />
          ) : (
            <X className="text-muted-foreground/60 mt-0.5 size-4 shrink-0" />
          )}
          <span
            className={
              it.ok ? 'text-foreground' : 'text-muted-foreground line-through'
            }
          >
            {it.text}
          </span>
        </li>
      ))}
    </ul>
  );
}
