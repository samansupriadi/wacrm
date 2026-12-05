'use client';

import { useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { ImagePlus, Loader2, Sparkles, Video, X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { MediaLibraryPicker } from '@/components/media/media-library-picker';
import { cn } from '@/lib/utils';
import {
  INSTAGRAM_MAX_CAPTION,
  MAX_MEDIA,
  validatePost,
  type IssueWithPlatform,
  type PostMedia,
  type SocialAccountSummary,
} from '@/lib/social/types';

import { PlatformIcon } from './platform-icon';
import type { SocialPost } from './social-planner';

type Mode = 'now' | 'schedule' | 'draft';

/** `datetime-local` value in the browser's time zone. */
function toLocalInput(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

function defaultTime(day?: Date | null): string {
  const d = day ? new Date(day) : new Date();
  if (day) d.setHours(9, 0, 0, 0);
  else {
    d.setHours(d.getHours() + 1, 0, 0, 0);
  }
  if (d.getTime() < Date.now() + 5 * 60_000)
    d.setTime(Date.now() + 60 * 60_000);
  return toLocalInput(d);
}

export function PostComposer({
  open,
  onOpenChange,
  accounts,
  post,
  day,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  accounts: SocialAccountSummary[];
  /** Editing an existing post; null for a new one. */
  post: SocialPost | null;
  /** Calendar day the user clicked, to prefill the schedule. */
  day?: Date | null;
  onSaved: () => void;
}) {
  const t = useTranslations('Social');
  const [caption, setCaption] = useState(post?.caption ?? '');
  const [media, setMedia] = useState<PostMedia[]>(post?.media ?? []);
  const [targets, setTargets] = useState<string[]>(
    post?.target_ids ?? (accounts.length === 1 ? [accounts[0].id] : [])
  );
  const [mode, setMode] = useState<Mode>(
    post
      ? post.status === 'draft'
        ? 'draft'
        : 'schedule'
      : day
        ? 'schedule'
        : 'now'
  );
  const [when, setWhen] = useState(
    post?.scheduled_at && new Date(post.scheduled_at).getTime() > Date.now()
      ? toLocalInput(new Date(post.scheduled_at))
      : defaultTime(day)
  );
  const [picker, setPicker] = useState(false);
  const [saving, setSaving] = useState(false);
  const [brief, setBrief] = useState('');
  const [aiOpen, setAiOpen] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [serverIssues, setServerIssues] = useState<IssueWithPlatform[]>([]);

  const platforms = useMemo(
    () => [
      ...new Set(
        accounts.filter((a) => targets.includes(a.id)).map((a) => a.platform)
      ),
    ],
    [accounts, targets]
  );
  const issues = useMemo(
    () =>
      validatePost(
        { caption, media, platforms },
        { requireTargets: mode !== 'draft' }
      ),
    [caption, media, platforms, mode]
  );
  const shown = issues.length ? issues : serverIssues;

  function toggle(id: string) {
    setTargets((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  async function writeCaption() {
    setAiBusy(true);
    try {
      const res = await fetch('/api/social/caption', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          brief,
          current: brief ? '' : caption,
          platforms,
        }),
      });
      const body = (await res.json().catch(() => null)) as {
        caption?: string;
        error?: string;
      } | null;
      if (!res.ok || !body?.caption) {
        toast.error(body?.error ?? t('composer.aiFailed'));
        return;
      }
      setCaption(body.caption);
      setAiOpen(false);
      setBrief('');
    } finally {
      setAiBusy(false);
    }
  }

  async function save() {
    setSaving(true);
    setServerIssues([]);
    try {
      const payload = {
        caption,
        media,
        targetIds: targets,
        mode,
        scheduledAt: mode === 'now' ? null : new Date(when).toISOString(),
      };
      const res = await fetch(
        post ? `/api/social/posts/${post.id}` : '/api/social/posts',
        {
          method: post ? 'PATCH' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }
      );
      const body = (await res.json().catch(() => null)) as {
        status?: string;
        error?: string;
        issues?: IssueWithPlatform[];
      } | null;
      if (!res.ok) {
        setServerIssues(body?.issues ?? []);
        toast.error(body?.error ?? t('composer.saveFailed'));
        return;
      }
      const s = body?.status ?? 'scheduled';
      if (s === 'failed' || s === 'partial')
        toast.error(t(`composer.result.${s}`));
      else toast.success(t(`composer.result.${s}`));
      onSaved();
      onOpenChange(false);
    } finally {
      setSaving(false);
    }
  }

  const igOver =
    platforms.includes('instagram') && caption.length > INSTAGRAM_MAX_CAPTION;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {post ? t('composer.editTitle') : t('composer.title')}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label>{t('composer.targets')}</Label>
            {accounts.length === 0 ? (
              <p className="text-muted-foreground text-sm">
                {t('composer.noAccounts')}
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {accounts.map((a) => {
                  const on = targets.includes(a.id);
                  return (
                    <button
                      key={a.id}
                      type="button"
                      aria-pressed={on}
                      onClick={() => toggle(a.id)}
                      className={cn(
                        'flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm transition-colors',
                        on
                          ? 'border-primary bg-primary/10 text-foreground'
                          : 'border-border text-muted-foreground hover:text-foreground'
                      )}
                    >
                      <PlatformIcon platform={a.platform} />
                      {a.platform === 'instagram' && a.username
                        ? `@${a.username}`
                        : a.name}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="caption">{t('composer.caption')}</Label>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setAiOpen((v) => !v)}
              >
                <Sparkles className="text-primary size-3.5" />{' '}
                {t('composer.aiButton')}
              </Button>
            </div>
            {aiOpen && (
              <div className="bg-muted/40 space-y-2 rounded-lg p-3">
                <Textarea
                  value={brief}
                  onChange={(e) => setBrief(e.target.value)}
                  rows={2}
                  placeholder={t('composer.aiBriefPlaceholder')}
                />
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    disabled={aiBusy || (!brief.trim() && !caption.trim())}
                    onClick={() => void writeCaption()}
                  >
                    {aiBusy && <Loader2 className="size-3.5 animate-spin" />}
                    {brief.trim()
                      ? t('composer.aiWrite')
                      : t('composer.aiImprove')}
                  </Button>
                  <span className="text-muted-foreground text-xs">
                    {t('composer.aiHint')}
                  </span>
                </div>
              </div>
            )}
            <Textarea
              id="caption"
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              rows={7}
              placeholder={t('composer.captionPlaceholder')}
            />
            <p
              className={cn(
                'text-right text-xs',
                igOver ? 'text-destructive' : 'text-muted-foreground'
              )}
            >
              {caption.length}
              {platforms.includes('instagram')
                ? ` / ${INSTAGRAM_MAX_CAPTION}`
                : ''}
            </p>
          </div>

          <div className="space-y-1.5">
            <Label>{t('composer.media')}</Label>
            <div className="flex flex-wrap gap-2">
              {media.map((m, i) => (
                <div
                  key={`${m.url}-${i}`}
                  className="border-border relative size-20 overflow-hidden rounded-md border"
                >
                  {m.kind === 'image' ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={m.url}
                      alt={m.name ?? ''}
                      className="size-full object-cover"
                    />
                  ) : (
                    <div className="bg-muted flex size-full items-center justify-center">
                      <Video className="text-muted-foreground size-6" />
                    </div>
                  )}
                  <button
                    type="button"
                    aria-label={t('composer.removeMedia')}
                    onClick={() =>
                      setMedia((prev) => prev.filter((_, j) => j !== i))
                    }
                    className="bg-background/90 absolute top-1 right-1 rounded-full p-0.5"
                  >
                    <X className="size-3" />
                  </button>
                </div>
              ))}
              {media.length < MAX_MEDIA && (
                <button
                  type="button"
                  onClick={() => setPicker(true)}
                  className="border-border text-muted-foreground hover:text-foreground flex size-20 flex-col items-center justify-center gap-1 rounded-md border border-dashed text-xs"
                >
                  <ImagePlus className="size-5" /> {t('composer.addMedia')}
                </button>
              )}
            </div>
            <p className="text-muted-foreground text-xs">
              {t('composer.mediaHint')}
            </p>
          </div>

          <div className="space-y-1.5">
            <Label>{t('composer.when')}</Label>
            <div
              className="border-border flex w-fit rounded-lg border p-0.5"
              role="radiogroup"
            >
              {(['now', 'schedule', 'draft'] as Mode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={mode === m}
                  onClick={() => setMode(m)}
                  className={cn(
                    'rounded-md px-3 py-1 text-sm transition-colors',
                    mode === m
                      ? 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  {t(`composer.modes.${m}`)}
                </button>
              ))}
            </div>
            {mode !== 'now' && (
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  type="datetime-local"
                  value={when}
                  onChange={(e) => setWhen(e.target.value)}
                  className="w-auto"
                />
                <span className="text-muted-foreground text-xs">
                  {mode === 'draft'
                    ? t('composer.draftDateHint')
                    : t('composer.scheduleHint')}
                </span>
              </div>
            )}
          </div>

          {shown.length > 0 && (
            <ul className="space-y-1 rounded-lg bg-amber-50 p-3 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
              {shown.map((i) => (
                <li key={`${i.issue}-${i.platform ?? ''}`}>
                  • {t(`issues.${i.issue}`)}
                </li>
              ))}
            </ul>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t('composer.cancel')}
          </Button>
          <Button
            onClick={() => void save()}
            disabled={saving || issues.length > 0}
          >
            {saving && <Loader2 className="size-4 animate-spin" />}
            {t(`composer.submit.${mode}`)}
          </Button>
        </DialogFooter>

        <MediaLibraryPicker
          open={picker}
          onOpenChange={setPicker}
          onSelect={(a) => {
            if (a.kind === 'document') {
              toast.error(t('composer.noDocuments'));
              return;
            }
            setMedia((prev) => [
              ...prev,
              {
                url: a.url,
                kind: a.kind as 'image' | 'video',
                mime: a.mime_type,
                name: a.name,
              },
            ]);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
