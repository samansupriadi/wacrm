'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { createClient } from '@/lib/supabase/client';
import { parseRate, type RateCard, type TemplateCategory } from '@/lib/reports/campaign-cost';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

const FIELDS: { category: TemplateCategory; column: string }[] = [
  { category: 'Marketing', column: 'wa_rate_marketing' },
  { category: 'Utility', column: 'wa_rate_utility' },
  { category: 'Authentication', column: 'wa_rate_authentication' },
];

/** Admin-only editor for the account's WhatsApp rate card (migration 071). */
export function RateCardDialog({
  open,
  onOpenChange,
  accountId,
  rates,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  accountId: string;
  rates: RateCard;
  onSaved: (rates: RateCard) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        {/* Mounted per open so the fields start from the saved rates. */}
        {open && (
          <RateCardForm
            accountId={accountId}
            rates={rates}
            onCancel={() => onOpenChange(false)}
            onSaved={(next) => {
              onSaved(next);
              onOpenChange(false);
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function RateCardForm({
  accountId,
  rates,
  onCancel,
  onSaved,
}: {
  accountId: string;
  rates: RateCard;
  onCancel: () => void;
  onSaved: (rates: RateCard) => void;
}) {
  const t = useTranslations('Reports.campaigns.rates');
  const [draft, setDraft] = useState<Record<TemplateCategory, string>>({
    Marketing: String(rates.Marketing),
    Utility: String(rates.Utility),
    Authentication: String(rates.Authentication),
  });
  const [currency, setCurrency] = useState(rates.currency);
  const [saving, setSaving] = useState(false);

  const parsed = Object.fromEntries(
    FIELDS.map(({ category }) => [category, parseRate(draft[category])]),
  ) as Record<TemplateCategory, number | null>;
  const currencyOk = /^[A-Z]{3}$/.test(currency.trim().toUpperCase());
  const valid = currencyOk && FIELDS.every(({ category }) => parsed[category] !== null);

  async function save() {
    if (!valid) return;
    setSaving(true);
    const next: RateCard = {
      currency: currency.trim().toUpperCase(),
      Marketing: parsed.Marketing!,
      Utility: parsed.Utility!,
      Authentication: parsed.Authentication!,
    };
    const { error } = await createClient()
      .from('accounts')
      .update({
        wa_rate_currency: next.currency,
        wa_rate_marketing: next.Marketing,
        wa_rate_utility: next.Utility,
        wa_rate_authentication: next.Authentication,
      })
      .eq('id', accountId);
    setSaving(false);
    if (error) {
      toast.error(t('saveFailed'));
      return;
    }
    toast.success(t('saved'));
    onSaved(next);
  }

  return (
    <>
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{t('description')}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="grid grid-cols-[1fr_120px] items-center gap-3">
            <Label htmlFor="rate-currency">{t('currency')}</Label>
            <Input
              id="rate-currency"
              value={currency}
              maxLength={3}
              onChange={(e) => setCurrency(e.target.value.toUpperCase())}
              aria-invalid={!currencyOk}
            />
          </div>
          {FIELDS.map(({ category }) => (
            <div key={category} className="grid grid-cols-[1fr_120px] items-center gap-3">
              <Label htmlFor={`rate-${category}`}>{t(`category.${category}`)}</Label>
              <Input
                id={`rate-${category}`}
                inputMode="decimal"
                value={draft[category]}
                onChange={(e) => setDraft((d) => ({ ...d, [category]: e.target.value }))}
                aria-invalid={parsed[category] === null}
              />
            </div>
          ))}
          <p className="text-xs text-muted-foreground">{t('hint')}</p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onCancel}>
            {t('cancel')}
          </Button>
          <Button onClick={() => void save()} disabled={!valid || saving}>
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            {t('save')}
          </Button>
        </DialogFooter>
    </>
  );
}
