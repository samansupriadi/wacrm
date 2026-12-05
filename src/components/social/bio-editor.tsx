'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import {
  ArrowDown,
  ArrowUp,
  Copy,
  ExternalLink,
  ImagePlus,
  Link2,
  Loader2,
  MessageCircle,
  Plus,
  Trash2,
} from 'lucide-react';

import { MediaLibraryPicker } from '@/components/media/media-library-picker';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { useCan } from '@/hooks/use-can';
import { BIO_MAX_LINKS, BIO_THEMES, type BioTheme } from '@/lib/social/bio';
import { cn } from '@/lib/utils';

interface EditLink {
  id: string;
  title: string;
  url: string;
}

interface BioState {
  slug: string;
  title: string;
  bio: string;
  avatar_url: string;
  theme: BioTheme;
  links: EditLink[];
  whatsapp_number: string;
  whatsapp_text: string;
  published: boolean;
}

const SWATCH: Record<BioTheme, string> = {
  violet: 'from-violet-600 to-pink-500',
  emerald: 'from-emerald-600 to-cyan-600',
  rose: 'from-rose-500 to-orange-400',
  amber: 'from-amber-400 to-red-500',
  slate: 'from-slate-900 to-zinc-700',
};

const newId = () => Math.random().toString(36).slice(2, 10);

export function BioEditor() {
  const t = useTranslations('Social.bio');
  const canEdit = useCan('edit-settings');
  const [state, setState] = useState<BioState | null>(null);
  const [stats, setStats] = useState<{
    views: number;
    clicks: Record<string, number>;
  } | null>(null);
  const [savedSlug, setSavedSlug] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [picker, setPicker] = useState(false);
  const [origin, setOrigin] = useState('');

  useEffect(() => {
     
    setOrigin(window.location.origin);
    void (async () => {
      const res = await fetch('/api/social/bio', { cache: 'no-store' });
      const body = (await res.json().catch(() => null)) as {
        page?:
          | (Omit<BioState, 'avatar_url' | 'whatsapp_number'> & {
              avatar_url: string | null;
              whatsapp_number: string | null;
              views: number;
              clicks: Record<string, number>;
            })
          | null;
        accountName?: string;
        suggestedSlug?: string;
      } | null;
      const p = body?.page;
      if (p) {
        setState({
          slug: p.slug,
          title: p.title,
          bio: p.bio,
          avatar_url: p.avatar_url ?? '',
          theme: p.theme,
          links: p.links ?? [],
          whatsapp_number: p.whatsapp_number ?? '',
          whatsapp_text: p.whatsapp_text ?? '',
          published: p.published,
        });
        setStats({ views: p.views, clicks: p.clicks ?? {} });
        setSavedSlug(p.published ? p.slug : null);
      } else {
        setState({
          slug: body?.suggestedSlug ?? '',
          title: body?.accountName ?? '',
          bio: '',
          avatar_url: '',
          theme: 'violet',
          links: [{ id: newId(), title: '', url: 'https://' }],
          whatsapp_number: '',
          whatsapp_text: '',
          published: false,
        });
      }
    })();
  }, []);

  if (!state) {
    return (
      <Loader2 className="text-muted-foreground mx-auto size-5 animate-spin" />
    );
  }

  const set = <K extends keyof BioState>(k: K, v: BioState[K]) =>
    setState((s) => (s ? { ...s, [k]: v } : s));
  const setLink = (i: number, patch: Partial<EditLink>) =>
    set(
      'links',
      state.links.map((l, j) => (j === i ? { ...l, ...patch } : l))
    );
  const move = (i: number, d: -1 | 1) => {
    const links = [...state.links];
    const j = i + d;
    if (j < 0 || j >= links.length) return;
    [links[i], links[j]] = [links[j], links[i]];
    set('links', links);
  };

  const publicUrl = `${origin}/l/${state.slug}`;

  async function save() {
    if (!state) return;
    setSaving(true);
    try {
      const res = await fetch('/api/social/bio', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...state,
          avatar_url: state.avatar_url.trim() || null,
          // Skip untouched empty rows instead of failing validation.
          links: state.links.filter(
            (l) => l.title.trim() || !['', 'https://'].includes(l.url.trim())
          ),
        }),
      });
      const body = (await res.json().catch(() => null)) as {
        error?: string;
        page?: {
          slug: string;
          published: boolean;
          views: number;
          clicks: Record<string, number>;
        };
      } | null;
      if (!res.ok) {
        toast.error(body?.error ?? t('saveFailed'));
        return;
      }
      toast.success(t('saved'));
      if (body?.page) {
        setSavedSlug(body.page.published ? body.page.slug : null);
        setStats({ views: body.page.views, clicks: body.page.clicks ?? {} });
      }
    } finally {
      setSaving(false);
    }
  }

  const totalClicks = Object.values(stats?.clicks ?? {}).reduce(
    (a, b) => a + b,
    0
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-foreground flex items-center gap-2 text-2xl font-bold tracking-tight">
            <Link2 className="text-primary size-6" /> {t('title')}
          </h1>
          <p className="text-muted-foreground mt-1 text-sm">
            {t('description')}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {savedSlug && (
            <>
              <Button
                variant="outline"
                onClick={() => {
                  void navigator.clipboard
                    .writeText(`${origin}/l/${savedSlug}`)
                    .then(() => toast.success(t('copied')));
                }}
              >
                <Copy className="size-4" /> {t('copyLink')}
              </Button>
              <a
                href={`/l/${savedSlug}`}
                target="_blank"
                rel="noreferrer"
                className={buttonVariants({ variant: 'outline' })}
              >
                <ExternalLink className="size-4" /> {t('open')}
              </a>
            </>
          )}
          {canEdit && (
            <Button onClick={() => void save()} disabled={saving}>
              {saving && <Loader2 className="size-4 animate-spin" />}{' '}
              {t('save')}
            </Button>
          )}
        </div>
      </div>

      {!canEdit && (
        <p className="text-muted-foreground text-sm">{t('adminOnly')}</p>
      )}

      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <fieldset disabled={!canEdit} className="min-w-0 space-y-4">
          <Card>
            <CardContent className="space-y-4 p-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-foreground text-sm font-medium">
                    {t('published')}
                  </p>
                  <p className="text-muted-foreground text-xs">
                    {t('publishedHint')}
                  </p>
                </div>
                <Switch
                  checked={state.published}
                  onCheckedChange={(v) => set('published', v)}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="bio-slug">{t('slug')}</Label>
                <div className="flex items-center gap-1">
                  <span className="text-muted-foreground shrink-0 text-sm">
                    {origin.replace(/^https?:\/\//, '')}/l/
                  </span>
                  <Input
                    id="bio-slug"
                    value={state.slug}
                    onChange={(e) =>
                      set(
                        'slug',
                        e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '')
                      )
                    }
                    maxLength={40}
                  />
                </div>
                <p className="text-muted-foreground text-xs">{t('slugHint')}</p>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="bio-title">{t('name')}</Label>
                <Input
                  id="bio-title"
                  value={state.title}
                  onChange={(e) => set('title', e.target.value)}
                  maxLength={80}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="bio-bio">{t('bioLabel')}</Label>
                <Textarea
                  id="bio-bio"
                  value={state.bio}
                  onChange={(e) => set('bio', e.target.value)}
                  maxLength={300}
                  rows={2}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="bio-avatar">{t('avatar')}</Label>
                <div className="flex gap-2">
                  <Input
                    id="bio-avatar"
                    value={state.avatar_url}
                    onChange={(e) => set('avatar_url', e.target.value)}
                    placeholder="https://…"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setPicker(true)}
                  >
                    <ImagePlus className="size-4" /> {t('pickImage')}
                  </Button>
                </div>
              </div>
              <div className="grid gap-1.5">
                <span className="text-foreground text-sm font-medium">
                  {t('theme')}
                </span>
                <div className="flex gap-2">
                  {BIO_THEMES.map((th) => (
                    <button
                      key={th}
                      type="button"
                      aria-label={t(`themes.${th}`)}
                      aria-pressed={state.theme === th}
                      onClick={() => set('theme', th)}
                      className={cn(
                        'size-9 rounded-full bg-gradient-to-br ring-offset-2 transition',
                        SWATCH[th],
                        state.theme === th
                          ? 'ring-primary ring-2'
                          : 'opacity-80 hover:opacity-100'
                      )}
                    />
                  ))}
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="space-y-3 p-4">
              <p className="text-foreground flex items-center gap-2 text-sm font-medium">
                <MessageCircle className="size-4 text-emerald-600" />{' '}
                {t('whatsappTitle')}
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                <div className="grid gap-1.5">
                  <Label htmlFor="bio-wa">{t('whatsappNumber')}</Label>
                  <Input
                    id="bio-wa"
                    value={state.whatsapp_number}
                    onChange={(e) => set('whatsapp_number', e.target.value)}
                    placeholder="0812…"
                    inputMode="tel"
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="bio-wa-text">{t('whatsappText')}</Label>
                  <Input
                    id="bio-wa-text"
                    value={state.whatsapp_text}
                    onChange={(e) => set('whatsapp_text', e.target.value)}
                    placeholder={t('whatsappTextPlaceholder')}
                    maxLength={300}
                  />
                </div>
              </div>
              <p className="text-muted-foreground text-xs">
                {t('whatsappHint')}
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="space-y-3 p-4">
              <div className="flex items-center justify-between">
                <p className="text-foreground text-sm font-medium">
                  {t('links')}
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={state.links.length >= BIO_MAX_LINKS}
                  onClick={() =>
                    set('links', [
                      ...state.links,
                      { id: newId(), title: '', url: 'https://' },
                    ])
                  }
                >
                  <Plus className="size-3.5" /> {t('addLink')}
                </Button>
              </div>
              {state.links.length === 0 && (
                <p className="text-muted-foreground text-sm">{t('noLinks')}</p>
              )}
              <ul className="space-y-2">
                {state.links.map((l, i) => (
                  <li
                    key={l.id}
                    className="border-border flex flex-col gap-2 rounded-lg border p-2 sm:flex-row sm:items-center"
                  >
                    <Input
                      value={l.title}
                      onChange={(e) => setLink(i, { title: e.target.value })}
                      placeholder={t('linkTitle')}
                      maxLength={80}
                      className="sm:w-48"
                    />
                    <Input
                      value={l.url}
                      onChange={(e) => setLink(i, { url: e.target.value })}
                      placeholder="https://…"
                    />
                    <div className="flex shrink-0 items-center gap-1">
                      {stats && (
                        <span className="text-muted-foreground w-14 text-right text-xs tabular-nums">
                          {t('clicks', { count: stats.clicks[l.id] ?? 0 })}
                        </span>
                      )}
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label={t('moveUp')}
                        onClick={() => move(i, -1)}
                        disabled={i === 0}
                      >
                        <ArrowUp className="size-4" />
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label={t('moveDown')}
                        onClick={() => move(i, 1)}
                        disabled={i === state.links.length - 1}
                      >
                        <ArrowDown className="size-4" />
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label={t('removeLink')}
                        onClick={() =>
                          set(
                            'links',
                            state.links.filter((_, j) => j !== i)
                          )
                        }
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </fieldset>

        <div className="space-y-3">
          {stats && (
            <Card>
              <CardContent className="grid grid-cols-2 gap-2 p-4 text-center">
                <div>
                  <p className="text-foreground text-xl font-semibold tabular-nums">
                    {stats.views}
                  </p>
                  <p className="text-muted-foreground text-xs">{t('views')}</p>
                </div>
                <div>
                  <p className="text-foreground text-xl font-semibold tabular-nums">
                    {totalClicks}
                  </p>
                  <p className="text-muted-foreground text-xs">
                    {t('totalClicks')}
                  </p>
                </div>
              </CardContent>
            </Card>
          )}
          <p className="text-muted-foreground text-xs font-medium">
            {t('preview')}
          </p>
          <div
            className={cn(
              'flex min-h-[460px] flex-col items-center gap-3 rounded-3xl bg-gradient-to-br p-5 text-white shadow-inner',
              SWATCH[state.theme]
            )}
          >
            {state.avatar_url.startsWith('http') ? (
              // eslint-disable-next-line @next/next/no-img-element -- preview of an arbitrary URL
              <img
                src={state.avatar_url}
                alt=""
                className="size-16 rounded-full object-cover ring-2 ring-white/40"
              />
            ) : (
              <div className="flex size-16 items-center justify-center rounded-full bg-white/20 text-xl font-bold">
                {(state.title || '?').slice(0, 1).toUpperCase()}
              </div>
            )}
            <p className="text-center font-bold">{state.title || t('name')}</p>
            {state.bio && (
              <p className="text-center text-xs whitespace-pre-line text-white/90">
                {state.bio}
              </p>
            )}
            {state.whatsapp_number && (
              <span className="w-full rounded-lg bg-black/70 py-2 text-center text-sm font-semibold">
                WhatsApp
              </span>
            )}
            {state.links
              .filter((l) => l.title.trim())
              .map((l) => (
                <span
                  key={l.id}
                  className={cn(
                    'w-full rounded-lg py-2 text-center text-sm font-medium',
                    state.theme === 'slate'
                      ? 'bg-white/10 ring-1 ring-white/20'
                      : 'bg-white/95 text-slate-900'
                  )}
                >
                  {l.title}
                </span>
              ))}
          </div>
          {savedSlug && (
            <p className="text-muted-foreground text-xs break-all">
              {publicUrl}
            </p>
          )}
          <p className="text-muted-foreground text-xs">{t('tip')}</p>
        </div>
      </div>

      <MediaLibraryPicker
        open={picker}
        onOpenChange={setPicker}
        onSelect={(a) => {
          if (a.kind !== 'image') {
            toast.error(t('imageOnly'));
            return;
          }
          set('avatar_url', a.url);
          setPicker(false);
        }}
      />
    </div>
  );
}
