'use client';

import { useCallback, useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Loader2, Megaphone, Plus, Trash2 } from 'lucide-react';

import type { Announcement, AnnouncementLevel } from '@/lib/announcements';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

const SELECT_CLS =
  'h-9 w-full rounded-lg border border-border bg-muted px-2.5 text-sm text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary';

function toLocalInput(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Platform admin: create, toggle and delete dashboard announcements. */
export function AnnouncementsAdmin() {
  const t = useTranslations('Admin.announcements');
  const locale = useLocale();
  const [items, setItems] = useState<Announcement[] | null>(null);
  const [editing, setEditing] = useState<Partial<Announcement> | null>(null);

  const load = useCallback(async () => {
    const res = await fetch('/api/admin/announcements', { cache: 'no-store' });
    if (res.ok)
      setItems(
        ((await res.json()) as { announcements: Announcement[] }).announcements
      );
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load() sets state only after an awaited fetch
    void load();
  }, [load]);

  async function toggle(a: Announcement) {
    const res = await fetch(`/api/admin/announcements/${a.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_active: !a.is_active }),
    });
    if (!res.ok) toast.error(t('saveFailed'));
    void load();
  }

  async function remove(a: Announcement) {
    if (!window.confirm(t('confirmDelete', { title: a.title }))) return;
    const res = await fetch(`/api/admin/announcements/${a.id}`, {
      method: 'DELETE',
    });
    if (!res.ok) toast.error(t('saveFailed'));
    void load();
  }

  const fmt = (iso: string | null) =>
    iso
      ? new Date(iso).toLocaleString(locale, {
          dateStyle: 'medium',
          timeStyle: 'short',
        })
      : '—';

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-3">
        <CardTitle className="text-foreground flex items-center gap-2">
          <Megaphone className="text-primary size-4" />
          {t('title')}
        </CardTitle>
        <Button
          size="sm"
          onClick={() => setEditing({ level: 'info', is_active: true })}
        >
          <Plus className="size-4" /> {t('new')}
        </Button>
      </CardHeader>
      <CardContent>
        {!items ? (
          <Loader2 className="text-muted-foreground size-5 animate-spin" />
        ) : items.length === 0 ? (
          <p className="text-muted-foreground text-sm">{t('empty')}</p>
        ) : (
          <ul className="divide-border divide-y">
            {items.map((a) => (
              <li key={a.id} className="flex flex-wrap items-start gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-foreground text-sm font-medium">
                    {a.title}{' '}
                    <span className="text-muted-foreground text-xs">
                      · {t(`levels.${a.level}`)}
                    </span>
                  </p>
                  <p className="text-muted-foreground text-xs">
                    {t('window', {
                      start: fmt(a.starts_at),
                      end: fmt(a.ends_at),
                    })}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void toggle(a)}
                >
                  {a.is_active ? t('deactivate') : t('activate')}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setEditing(a)}
                >
                  {t('edit')}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  aria-label={t('delete')}
                  onClick={() => void remove(a)}
                >
                  <Trash2 className="size-4" />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
      {editing && (
        <AnnouncementDialog
          initial={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void load();
          }}
        />
      )}
    </Card>
  );
}

function AnnouncementDialog({
  initial,
  onClose,
  onSaved,
}: {
  initial: Partial<Announcement>;
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useTranslations('Admin.announcements');
  const [title, setTitle] = useState(initial.title ?? '');
  const [body, setBody] = useState(initial.body ?? '');
  const [linkUrl, setLinkUrl] = useState(initial.link_url ?? '');
  const [linkLabel, setLinkLabel] = useState(initial.link_label ?? '');
  const [level, setLevel] = useState<AnnouncementLevel>(
    initial.level ?? 'info'
  );
  const [startsAt, setStartsAt] = useState(
    toLocalInput(initial.starts_at ?? null)
  );
  const [endsAt, setEndsAt] = useState(toLocalInput(initial.ends_at ?? null));
  const [saving, setSaving] = useState(false);

  async function save() {
    setSaving(true);
    const payload: Record<string, unknown> = {
      title,
      body,
      link_url: linkUrl || null,
      link_label: linkLabel || null,
      level,
      ends_at: endsAt ? new Date(endsAt).toISOString() : null,
    };
    if (startsAt) payload.starts_at = new Date(startsAt).toISOString();
    const res = await fetch(
      initial.id
        ? `/api/admin/announcements/${initial.id}`
        : '/api/admin/announcements',
      {
        method: initial.id ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }
    );
    setSaving(false);
    if (!res.ok) {
      const b = (await res.json().catch(() => null)) as {
        error?: string;
      } | null;
      toast.error(b?.error ?? t('saveFailed'));
      return;
    }
    toast.success(t('saved'));
    onSaved();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {initial.id ? t('editTitle') : t('newTitle')}
          </DialogTitle>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1.5">
            <Label>{t('fieldTitle')}</Label>
            <Input
              value={title}
              maxLength={160}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
          <div className="grid gap-1.5">
            <Label>{t('fieldBody')}</Label>
            <Textarea
              value={body}
              maxLength={1000}
              rows={3}
              onChange={(e) => setBody(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label>{t('fieldLinkUrl')}</Label>
              <Input
                value={linkUrl}
                placeholder={t('linkPlaceholder')}
                onChange={(e) => setLinkUrl(e.target.value)}
              />
            </div>
            <div className="grid gap-1.5">
              <Label>{t('fieldLinkLabel')}</Label>
              <Input
                value={linkLabel}
                maxLength={60}
                onChange={(e) => setLinkLabel(e.target.value)}
              />
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label>{t('fieldLevel')}</Label>
            <select
              className={SELECT_CLS}
              value={level}
              onChange={(e) => setLevel(e.target.value as AnnouncementLevel)}
            >
              {(['info', 'warning', 'success'] as const).map((l) => (
                <option key={l} value={l}>
                  {t(`levels.${l}`)}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label>{t('fieldStarts')}</Label>
              <Input
                type="datetime-local"
                value={startsAt}
                onChange={(e) => setStartsAt(e.target.value)}
              />
            </div>
            <div className="grid gap-1.5">
              <Label>{t('fieldEnds')}</Label>
              <Input
                type="datetime-local"
                value={endsAt}
                onChange={(e) => setEndsAt(e.target.value)}
              />
            </div>
          </div>
          <p className="text-muted-foreground text-xs">{t('windowHint')}</p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button
            onClick={() => void save()}
            disabled={saving || !title.trim()}
          >
            {saving ? <Loader2 className="size-4 animate-spin" /> : t('save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
