'use client';

import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Bot, Loader2, Pencil, Plus, Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { useCan } from '@/hooks/use-can';
import type { SocialAccountSummary } from '@/lib/social/types';
import { cn } from '@/lib/utils';

import { PlatformIcon } from './platform-icon';

interface Rule {
  id: string;
  name: string;
  social_account_ids: string[];
  object_id: string | null;
  keywords: string[];
  reply_text: string;
  dm_text: string;
  active: boolean;
  fired_count: number;
  last_fired_at: string | null;
}

interface Draft {
  id: string | null;
  name: string;
  social_account_ids: string[];
  object_id: string;
  keywords: string;
  reply_text: string;
  dm_text: string;
  active: boolean;
}

const emptyDraft = (): Draft => ({
  id: null,
  name: '',
  social_account_ids: [],
  object_id: '',
  keywords: '',
  reply_text: '',
  dm_text: '',
  active: true,
});

export function SocialRules() {
  const t = useTranslations('Social.rules');
  const locale = useLocale();
  const canManage = useCan('edit-settings');
  const params = useSearchParams();

  const [rules, setRules] = useState<Rule[] | null>(null);
  const [accounts, setAccounts] = useState<SocialAccountSummary[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const [r, a] = await Promise.all([
      fetch('/api/social/rules', { cache: 'no-store' }).then((x) => x.json()),
      fetch('/api/social/accounts', { cache: 'no-store' }).then((x) =>
        x.json()
      ),
    ]);
    setRules((r?.rules as Rule[]) ?? []);
    setAccounts(
      ((a?.accounts as SocialAccountSummary[]) ?? []).filter(
        (x) => x.platform !== 'telegram'
      )
    );
  }, []);

  useEffect(() => {
     
    void load();
  }, [load]);

  // Arriving from the Feed: start a rule for that post.
  useEffect(() => {
    const object = params.get('object');
    if (!object || !canManage) return;
    const account = params.get('account');
     
    setDraft({
      ...emptyDraft(),
      object_id: object,
      social_account_ids: account ? [account] : [],
    });
  }, [params, canManage]);

  async function save() {
    if (!draft) return;
    setSaving(true);
    try {
      const payload = {
        name: draft.name,
        social_account_ids: draft.social_account_ids,
        object_id: draft.object_id.trim() || null,
        keywords: draft.keywords
          .split(',')
          .map((k) => k.trim())
          .filter(Boolean),
        reply_text: draft.reply_text,
        dm_text: draft.dm_text,
        active: draft.active,
      };
      const res = await fetch(
        draft.id ? `/api/social/rules/${draft.id}` : '/api/social/rules',
        {
          method: draft.id ? 'PATCH' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }
      );
      const body = (await res.json().catch(() => null)) as {
        error?: string;
      } | null;
      if (!res.ok) {
        toast.error(body?.error ?? t('saveFailed'));
        return;
      }
      toast.success(t('saved'));
      setDraft(null);
      await load();
    } finally {
      setSaving(false);
    }
  }

  async function toggle(rule: Rule, active: boolean) {
    setRules((rs) =>
      rs ? rs.map((r) => (r.id === rule.id ? { ...r, active } : r)) : rs
    );
    const res = await fetch(`/api/social/rules/${rule.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ active }),
    });
    if (!res.ok) {
      toast.error(t('saveFailed'));
      await load();
    }
  }

  async function remove(rule: Rule) {
    if (!window.confirm(t('confirmDelete', { name: rule.name }))) return;
    const res = await fetch(`/api/social/rules/${rule.id}`, {
      method: 'DELETE',
    });
    if (!res.ok) toast.error(t('saveFailed'));
    await load();
  }

  const accountName = (id: string) => {
    const a = accounts.find((x) => x.id === id);
    if (!a) return null;
    return {
      platform: a.platform,
      label: a.username ? `@${a.username}` : a.name,
    };
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-foreground flex items-center gap-2 text-2xl font-semibold tracking-tight">
            <Bot className="text-primary size-6" /> {t('title')}
          </h1>
          <p className="text-muted-foreground mt-1 max-w-3xl text-sm">
            {t('description')}
          </p>
        </div>
        {canManage && (
          <Button onClick={() => setDraft(emptyDraft())}>
            <Plus className="size-4" /> {t('newRule')}
          </Button>
        )}
      </div>

      {rules === null ? (
        <Loader2 className="text-muted-foreground mx-auto size-5 animate-spin" />
      ) : rules.length === 0 ? (
        <Card>
          <CardContent className="text-muted-foreground space-y-1 py-10 text-center text-sm">
            <p className="text-foreground font-medium">{t('empty')}</p>
            <p>{t('emptyHint')}</p>
          </CardContent>
        </Card>
      ) : (
        <ul className="space-y-3">
          {rules.map((r) => (
            <li key={r.id}>
              <Card className={cn(!r.active && 'opacity-70')}>
                <CardContent className="flex flex-wrap items-start gap-3 p-4">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <p className="text-foreground font-semibold">{r.name}</p>
                    <div className="flex flex-wrap gap-1.5 text-xs">
                      {r.social_account_ids.length === 0 ? (
                        <span className="bg-muted rounded px-1.5 py-0.5">
                          {t('allAccounts')}
                        </span>
                      ) : (
                        r.social_account_ids.map((id) => {
                          const a = accountName(id);
                          return (
                            <span
                              key={id}
                              className="bg-muted flex items-center gap-1 rounded px-1.5 py-0.5"
                            >
                              {a && <PlatformIcon platform={a.platform} />}
                              {a?.label ?? t('disconnected')}
                            </span>
                          );
                        })
                      )}
                      <span className="bg-muted rounded px-1.5 py-0.5">
                        {r.object_id ? t('onePost') : t('anyPost')}
                      </span>
                      <span className="bg-muted rounded px-1.5 py-0.5">
                        {r.keywords.length
                          ? t('keywordsList', { list: r.keywords.join(', ') })
                          : t('anyComment')}
                      </span>
                    </div>
                    {r.reply_text && (
                      <p className="text-sm">
                        <span className="text-muted-foreground">
                          {t('publicReply')}:
                        </span>{' '}
                        {r.reply_text}
                      </p>
                    )}
                    {r.dm_text && (
                      <p className="text-sm">
                        <span className="text-muted-foreground">
                          {t('dm')}:
                        </span>{' '}
                        {r.dm_text}
                      </p>
                    )}
                    <p className="text-muted-foreground text-xs">
                      {t('fired', { count: r.fired_count })}
                      {r.last_fired_at &&
                        ` · ${t('lastFired', {
                          when: new Date(r.last_fired_at).toLocaleString(
                            locale,
                            {
                              day: 'numeric',
                              month: 'short',
                              hour: '2-digit',
                              minute: '2-digit',
                            }
                          ),
                        })}`}
                    </p>
                  </div>
                  {canManage && (
                    <div className="flex items-center gap-1">
                      <Switch
                        checked={r.active}
                        onCheckedChange={(v) => void toggle(r, v)}
                        aria-label={t('active')}
                      />
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={t('edit')}
                        onClick={() =>
                          setDraft({
                            id: r.id,
                            name: r.name,
                            social_account_ids: r.social_account_ids,
                            object_id: r.object_id ?? '',
                            keywords: r.keywords.join(', '),
                            reply_text: r.reply_text,
                            dm_text: r.dm_text,
                            active: r.active,
                          })
                        }
                      >
                        <Pencil className="size-4" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={t('delete')}
                        onClick={() => void remove(r)}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  )}
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      )}

      <p className="text-muted-foreground text-xs">{t('footnote')}</p>

      <Dialog open={draft !== null} onOpenChange={(o) => !o && setDraft(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {draft?.id ? t('editRule') : t('newRule')}
            </DialogTitle>
            <DialogDescription>{t('formHint')}</DialogDescription>
          </DialogHeader>
          {draft && (
            <div className="space-y-3">
              <div className="grid gap-1.5">
                <Label htmlFor="rule-name">{t('name')}</Label>
                <Input
                  id="rule-name"
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  placeholder={t('namePlaceholder')}
                  maxLength={80}
                />
              </div>
              <div className="grid gap-1.5">
                <span className="text-sm font-medium">{t('accounts')}</span>
                <div className="flex flex-wrap gap-1.5">
                  {accounts.map((a) => {
                    const on = draft.social_account_ids.includes(a.id);
                    return (
                      <button
                        key={a.id}
                        type="button"
                        aria-pressed={on}
                        onClick={() =>
                          setDraft({
                            ...draft,
                            social_account_ids: on
                              ? draft.social_account_ids.filter(
                                  (x) => x !== a.id
                                )
                              : [...draft.social_account_ids, a.id],
                          })
                        }
                        className={cn(
                          'flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs',
                          on
                            ? 'border-primary bg-primary/10'
                            : 'border-border text-muted-foreground'
                        )}
                      >
                        <PlatformIcon platform={a.platform} />
                        {a.username ? `@${a.username}` : a.name}
                      </button>
                    );
                  })}
                </div>
                <p className="text-muted-foreground text-xs">
                  {t('accountsHint')}
                </p>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="rule-object">{t('postId')}</Label>
                <Input
                  id="rule-object"
                  value={draft.object_id}
                  onChange={(e) =>
                    setDraft({ ...draft, object_id: e.target.value })
                  }
                  placeholder={t('postIdPlaceholder')}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="rule-keywords">{t('keywords')}</Label>
                <Input
                  id="rule-keywords"
                  value={draft.keywords}
                  onChange={(e) =>
                    setDraft({ ...draft, keywords: e.target.value })
                  }
                  placeholder={t('keywordsPlaceholder')}
                />
                <p className="text-muted-foreground text-xs">
                  {t('keywordsHint')}
                </p>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="rule-reply">{t('publicReply')}</Label>
                <Textarea
                  id="rule-reply"
                  rows={2}
                  maxLength={1000}
                  value={draft.reply_text}
                  onChange={(e) =>
                    setDraft({ ...draft, reply_text: e.target.value })
                  }
                  placeholder={t('replyPlaceholder')}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="rule-dm">{t('dm')}</Label>
                <Textarea
                  id="rule-dm"
                  rows={3}
                  maxLength={1000}
                  value={draft.dm_text}
                  onChange={(e) =>
                    setDraft({ ...draft, dm_text: e.target.value })
                  }
                  placeholder={t('dmPlaceholder')}
                />
                <p className="text-muted-foreground text-xs">{t('dmHint')}</p>
              </div>
              <div className="flex items-center gap-2">
                <Switch
                  checked={draft.active}
                  onCheckedChange={(v) => setDraft({ ...draft, active: v })}
                />
                <span className="text-sm">{t('active')}</span>
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDraft(null)}>
              {t('cancel')}
            </Button>
            <Button onClick={() => void save()} disabled={saving}>
              {saving && <Loader2 className="size-4 animate-spin" />}{' '}
              {t('save')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
