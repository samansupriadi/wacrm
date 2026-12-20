'use client';

import { useCallback, useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Building2, Loader2, Search } from 'lucide-react';

import { useBilling } from '@/hooks/use-billing';
import {
  SUBSCRIPTION_STATUSES,
  formatIdr,
  type Plan,
  type Subscription,
  type SubscriptionStatus,
} from '@/lib/billing/plans';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { AnnouncementsAdmin } from '@/components/admin/announcements-admin';
import { AffiliatesAdmin } from '@/components/admin/affiliates-admin';
import { MetaSetupAdmin } from '@/components/admin/meta-setup-admin';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

interface AccountRow {
  id: string;
  name: string;
  created_at: string;
  owner_email: string | null;
  members: number;
  contacts: number;
  subscription: Subscription | null;
  effective_plan_id: string;
}

interface AdminData {
  accounts: AccountRow[];
  total: number;
  page: number;
  pageSize: number;
  plans: Plan[];
  stats: {
    accounts: number;
    paying: number;
    trialing: number;
    suspended: number;
    mrr: number;
    revenueThisMonth: number;
  };
}

const SELECT_CLS =
  'h-9 w-full rounded-lg border border-border bg-muted px-2.5 text-sm text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary';

/** ISO → value for <input type="date"> (local date). */
function toDateInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** <input type="date"> → ISO at the END of that local day, or null. */
function fromDateInput(v: string): string | null {
  if (!v) return null;
  const d = new Date(`${v}T23:59:59`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export default function PlatformAdminPage() {
  const t = useTranslations('Admin');
  const tStatus = useTranslations('Billing.status');
  const locale = useLocale();
  const { billing, loading: billingLoading } = useBilling();

  const [data, setData] = useState<AdminData | null>(null);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [editing, setEditing] = useState<AccountRow | null>(null);
  const [editingPlan, setEditingPlan] = useState<Plan | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page) });
      if (query.trim()) params.set('q', query.trim());
      const res = await fetch(`/api/admin/accounts?${params}`, {
        cache: 'no-store',
      });
      if (!res.ok) throw new Error(String(res.status));
      setData((await res.json()) as AdminData);
    } catch {
      toast.error(t('loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [page, query, t]);

  useEffect(() => {
    if (billing?.isPlatformAdmin) void load();
    // `query` is applied on submit, not per keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [billing?.isPlatformAdmin, page]);

  if (billingLoading) return null;
  if (!billing?.isPlatformAdmin) {
    return <p className="text-muted-foreground text-sm">{t('forbidden')}</p>;
  }

  const fmtLimit = (n: number | null) =>
    n === null ? '∞' : new Intl.NumberFormat(locale).format(n);
  const planName = (id: string) =>
    data?.plans.find((p) => p.id === id)?.name ?? id;
  const stats = data?.stats;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-foreground flex items-center gap-2 text-2xl font-semibold tracking-tight">
          <Building2 className="text-primary size-6" /> {t('title')}
        </h1>
        <p className="text-muted-foreground mt-1 text-sm">{t('description')}</p>
      </div>

      <MetaSetupAdmin />

      {stats && (
        <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {[
            [t('statAccounts'), String(stats.accounts)],
            [t('statPaying'), String(stats.paying)],
            [t('statTrialing'), String(stats.trialing)],
            [t('statSuspended'), String(stats.suspended)],
            [t('statMrr'), formatIdr(stats.mrr)],
            [t('statRevenue'), formatIdr(stats.revenueThisMonth)],
          ].map(([label, value]) => (
            <Card key={label}>
              <CardContent className="p-4">
                <p className="text-muted-foreground text-xs">{label}</p>
                <p className="text-foreground mt-1 text-lg font-semibold">
                  {value}
                </p>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
          <CardTitle className="text-foreground">{t('tenants')}</CardTitle>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              setPage(0);
              void load();
            }}
          >
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('searchPlaceholder')}
              className="w-56"
            />
            <Button
              type="submit"
              variant="outline"
              size="icon"
              aria-label={t('search')}
            >
              <Search className="size-4" />
            </Button>
          </form>
        </CardHeader>
        <CardContent>
          {loading && !data ? (
            <Loader2 className="text-muted-foreground size-5 animate-spin" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-muted-foreground text-left">
                  <tr>
                    <th className="py-2 pr-3 font-medium">{t('colAccount')}</th>
                    <th className="py-2 pr-3 font-medium">{t('colPlan')}</th>
                    <th className="py-2 pr-3 font-medium">{t('colStatus')}</th>
                    <th className="py-2 pr-3 font-medium">{t('colUntil')}</th>
                    <th className="py-2 pr-3 font-medium">{t('colUsage')}</th>
                    <th className="py-2" />
                  </tr>
                </thead>
                <tbody>
                  {data?.accounts.map((a) => {
                    const sub = a.subscription;
                    const until =
                      sub?.status === 'trialing'
                        ? sub.trial_ends_at
                        : sub?.current_period_end;
                    return (
                      <tr
                        key={a.id}
                        className="border-border border-t align-top"
                      >
                        <td className="py-2 pr-3">
                          <p className="text-foreground font-medium">
                            {a.name}
                          </p>
                          <p className="text-muted-foreground text-xs">
                            {a.owner_email ?? '—'}
                          </p>
                        </td>
                        <td className="text-foreground py-2 pr-3">
                          {planName(a.effective_plan_id)}
                          {sub && sub.plan_id !== a.effective_plan_id && (
                            <span className="text-muted-foreground block text-xs">
                              {t('subscribedTo', {
                                plan: planName(sub.plan_id),
                              })}
                            </span>
                          )}
                        </td>
                        <td className="text-foreground py-2 pr-3">
                          {sub ? tStatus(sub.status) : '—'}
                        </td>
                        <td className="text-foreground py-2 pr-3">
                          {until
                            ? new Date(until).toLocaleDateString(locale, {
                                dateStyle: 'medium',
                              })
                            : '—'}
                        </td>
                        <td className="text-muted-foreground py-2 pr-3">
                          {t('usageCell', {
                            members: a.members,
                            contacts: a.contacts,
                          })}
                        </td>
                        <td className="py-2 text-right">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setEditing(a)}
                          >
                            {t('manage')}
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {data && data.total > data.pageSize && (
                <div className="text-muted-foreground mt-3 flex items-center justify-end gap-2 text-sm">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={page === 0}
                    onClick={() => setPage((p) => p - 1)}
                  >
                    {t('prev')}
                  </Button>
                  <span>
                    {t('pageOf', {
                      page: page + 1,
                      pages: Math.ceil(data.total / data.pageSize),
                    })}
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={(page + 1) * data.pageSize >= data.total}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    {t('next')}
                  </Button>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {data && (
        <Card>
          <CardHeader>
            <CardTitle className="text-foreground">{t('plans')}</CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-muted-foreground text-left">
                <tr>
                  <th className="py-2 pr-3 font-medium">{t('colPlan')}</th>
                  <th className="py-2 pr-3 font-medium">{t('colPrice')}</th>
                  <th className="py-2 pr-3 font-medium">{t('colLimits')}</th>
                  <th className="py-2 pr-3 font-medium">{t('colVisible')}</th>
                  <th className="py-2" />
                </tr>
              </thead>
              <tbody>
                {data.plans.map((p) => (
                  <tr key={p.id} className="border-border border-t">
                    <td className="text-foreground py-2 pr-3 font-medium">
                      {p.name}{' '}
                      <span className="text-muted-foreground text-xs">
                        ({p.id})
                      </span>
                    </td>
                    <td className="text-foreground py-2 pr-3">
                      {formatIdr(p.price_monthly_idr)}
                    </td>
                    <td className="text-muted-foreground py-2 pr-3">
                      {t('limitsCell', {
                        members: fmtLimit(p.max_members),
                        contacts: fmtLimit(p.max_contacts),
                        broadcasts: fmtLimit(p.max_broadcasts_per_month),
                      })}
                      {p.ai_enabled ? ' · AI' : ''}
                      {p.api_enabled ? ' · API' : ''}
                    </td>
                    <td className="text-foreground py-2 pr-3">
                      {p.is_public ? t('yes') : t('no')}
                    </td>
                    <td className="py-2 text-right">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setEditingPlan(p)}
                      >
                        {t('edit')}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      <AnnouncementsAdmin />
      <AffiliatesAdmin />

      {editing && data && (
        <EditSubscriptionDialog
          account={editing}
          plans={data.plans}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void load();
          }}
        />
      )}
      {editingPlan && (
        <EditPlanDialog
          plan={editingPlan}
          onClose={() => setEditingPlan(null)}
          onSaved={() => {
            setEditingPlan(null);
            void load();
          }}
        />
      )}
    </div>
  );
}

function EditSubscriptionDialog({
  account,
  plans,
  onClose,
  onSaved,
}: {
  account: AccountRow;
  plans: Plan[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useTranslations('Admin');
  const tStatus = useTranslations('Billing.status');
  const sub = account.subscription;
  const [planId, setPlanId] = useState(sub?.plan_id ?? 'free');
  const [status, setStatus] = useState<SubscriptionStatus>(
    sub?.status ?? 'active'
  );
  const [trialEnds, setTrialEnds] = useState(toDateInput(sub?.trial_ends_at));
  const [periodEnds, setPeriodEnds] = useState(
    toDateInput(sub?.current_period_end)
  );
  const [note, setNote] = useState(sub?.note ?? '');
  const [saving, setSaving] = useState(false);

  async function save() {
    setSaving(true);
    const res = await fetch(`/api/admin/accounts/${account.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        planId,
        status,
        trialEndsAt: fromDateInput(trialEnds),
        currentPeriodEnd: fromDateInput(periodEnds),
        note: note.trim() || null,
      }),
    });
    setSaving(false);
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as {
        error?: string;
      } | null;
      toast.error(body?.error ?? t('saveFailed'));
      return;
    }
    toast.success(t('saved'));
    onSaved();
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('manageTitle', { name: account.name })}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1.5">
            <Label>{t('fieldPlan')}</Label>
            <select
              className={SELECT_CLS}
              value={planId}
              onChange={(e) => setPlanId(e.target.value)}
            >
              {plans.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div className="grid gap-1.5">
            <Label>{t('fieldStatus')}</Label>
            <select
              className={SELECT_CLS}
              value={status}
              onChange={(e) => setStatus(e.target.value as SubscriptionStatus)}
            >
              {SUBSCRIPTION_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {tStatus(s)}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label>{t('fieldTrialEnds')}</Label>
              <Input
                type="date"
                value={trialEnds}
                onChange={(e) => setTrialEnds(e.target.value)}
              />
            </div>
            <div className="grid gap-1.5">
              <Label>{t('fieldPeriodEnds')}</Label>
              <Input
                type="date"
                value={periodEnds}
                onChange={(e) => setPeriodEnds(e.target.value)}
              />
            </div>
          </div>
          <p className="text-muted-foreground text-xs">{t('datesHint')}</p>
          <div className="grid gap-1.5">
            <Label>{t('fieldNote')}</Label>
            <Input
              value={note}
              maxLength={500}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t('notePlaceholder')}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button onClick={() => void save()} disabled={saving}>
            {saving ? <Loader2 className="size-4 animate-spin" /> : t('save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function EditPlanDialog({
  plan,
  onClose,
  onSaved,
}: {
  plan: Plan;
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useTranslations('Admin');
  const [name, setName] = useState(plan.name);
  const [description, setDescription] = useState(plan.description);
  const [price, setPrice] = useState(String(plan.price_monthly_idr));
  const [members, setMembers] = useState(plan.max_members?.toString() ?? '');
  const [contacts, setContacts] = useState(plan.max_contacts?.toString() ?? '');
  const [broadcasts, setBroadcasts] = useState(
    plan.max_broadcasts_per_month?.toString() ?? ''
  );
  const [ai, setAi] = useState(plan.ai_enabled);
  const [api, setApi] = useState(plan.api_enabled);
  const [isPublic, setIsPublic] = useState(plan.is_public);
  const [saving, setSaving] = useState(false);

  const num = (v: string) => (v.trim() === '' ? null : Number.parseInt(v, 10));

  async function save() {
    setSaving(true);
    const res = await fetch(`/api/admin/plans/${plan.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name,
        description,
        price_monthly_idr: Number.parseInt(price, 10) || 0,
        max_members: num(members),
        max_contacts: num(contacts),
        max_broadcasts_per_month: num(broadcasts),
        ai_enabled: ai,
        api_enabled: api,
        is_public: isPublic,
      }),
    });
    setSaving(false);
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as {
        error?: string;
      } | null;
      toast.error(body?.error ?? t('saveFailed'));
      return;
    }
    toast.success(t('saved'));
    onSaved();
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('editPlanTitle', { name: plan.name })}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1.5">
            <Label>{t('fieldName')}</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="grid gap-1.5">
            <Label>{t('fieldDescription')}</Label>
            <Input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          <div className="grid gap-1.5">
            <Label>{t('fieldPrice')}</Label>
            <Input
              type="number"
              min={0}
              value={price}
              onChange={(e) => setPrice(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div className="grid gap-1.5">
              <Label>{t('fieldMembers')}</Label>
              <Input
                type="number"
                min={1}
                value={members}
                onChange={(e) => setMembers(e.target.value)}
                placeholder="∞"
              />
            </div>
            <div className="grid gap-1.5">
              <Label>{t('fieldContacts')}</Label>
              <Input
                type="number"
                min={0}
                value={contacts}
                onChange={(e) => setContacts(e.target.value)}
                placeholder="∞"
              />
            </div>
            <div className="grid gap-1.5">
              <Label>{t('fieldBroadcasts')}</Label>
              <Input
                type="number"
                min={0}
                value={broadcasts}
                onChange={(e) => setBroadcasts(e.target.value)}
                placeholder="∞"
              />
            </div>
          </div>
          <p className="text-muted-foreground text-xs">{t('unlimitedHint')}</p>
          <div className="text-foreground flex flex-wrap gap-4 text-sm">
            {(
              [
                [t('fieldAi'), ai, setAi],
                [t('fieldApi'), api, setApi],
                [t('fieldPublic'), isPublic, setIsPublic],
              ] as const
            ).map(([label, value, set]) => (
              <label key={label} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={value}
                  onChange={(e) => set(e.target.checked)}
                />
                {label}
              </label>
            ))}
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button onClick={() => void save()} disabled={saving}>
            {saving ? <Loader2 className="size-4 animate-spin" /> : t('save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
