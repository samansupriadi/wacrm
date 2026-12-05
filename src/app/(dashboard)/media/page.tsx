'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import {
  Copy,
  ExternalLink,
  ImageIcon,
  Loader2,
  Trash2,
  Upload,
} from 'lucide-react';

import { useAuth } from '@/hooks/use-auth';
import { useCan } from '@/hooks/use-can';
import {
  deleteFromLibrary,
  formatBytes,
  LIBRARY_ACCEPT,
  listLibrary,
  uploadToLibrary,
  validateLibraryFile,
  type LibraryKind,
  type MediaAsset,
} from '@/lib/media/library';
import { AssetThumb } from '@/components/media/media-library-picker';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent } from '@/components/ui/card';
import { cn } from '@/lib/utils';

const FILTERS = ['all', 'image', 'video', 'document'] as const;

export default function MediaLibraryPage() {
  const t = useTranslations('Media');
  const locale = useLocale();
  const { accountId, user } = useAuth();
  const canWrite = useCan('send-messages');
  const inputRef = useRef<HTMLInputElement>(null);

  const [assets, setAssets] = useState<MediaAsset[] | null>(null);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('all');
  const [query, setQuery] = useState('');
  const [uploading, setUploading] = useState(0);

  const load = useCallback(async () => {
    if (!accountId) return;
    try {
      setAssets(await listLibrary(accountId));
    } catch {
      toast.error(t('loadFailed'));
      setAssets([]);
    }
  }, [accountId, t]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleFiles(files: FileList | null) {
    if (!files || !accountId || !user) return;
    const list = Array.from(files);
    setUploading((n) => n + list.length);
    for (const file of list) {
      const problem = validateLibraryFile(file);
      if (problem) {
        toast.error(t(`errors.${problem}`, { name: file.name }));
        setUploading((n) => n - 1);
        continue;
      }
      try {
        const asset = await uploadToLibrary(accountId, user.id, file);
        setAssets((prev) => [asset, ...(prev ?? [])]);
      } catch (err) {
        toast.error(
          t('errors.uploadFailed', {
            name: file.name,
            reason: err instanceof Error ? err.message : '',
          })
        );
      } finally {
        setUploading((n) => n - 1);
      }
    }
  }

  async function remove(asset: MediaAsset) {
    if (!window.confirm(t('confirmDelete', { name: asset.name }))) return;
    try {
      await deleteFromLibrary(asset);
      setAssets((prev) => (prev ?? []).filter((a) => a.id !== asset.id));
    } catch {
      toast.error(t('deleteFailed'));
    }
  }

  const visible = (assets ?? []).filter(
    (a) =>
      (filter === 'all' || a.kind === (filter as LibraryKind)) &&
      a.name.toLowerCase().includes(query.trim().toLowerCase())
  );
  const totalBytes = (assets ?? []).reduce(
    (s, a) => s + Number(a.size_bytes),
    0
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-foreground flex items-center gap-2 text-2xl font-bold tracking-tight">
            <ImageIcon className="text-primary size-6" /> {t('title')}
          </h1>
          <p className="text-muted-foreground mt-1 text-sm">
            {t('description')}{' '}
            {assets &&
              t('summary', {
                count: assets.length,
                size: formatBytes(totalBytes),
              })}
          </p>
        </div>
        {canWrite && (
          <>
            <input
              ref={inputRef}
              type="file"
              multiple
              accept={LIBRARY_ACCEPT}
              className="hidden"
              onChange={(e) => {
                void handleFiles(e.target.files);
                e.target.value = '';
              }}
            />
            <Button
              onClick={() => inputRef.current?.click()}
              disabled={uploading > 0}
            >
              {uploading > 0 ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Upload className="size-4" />
              )}
              {uploading > 0
                ? t('uploading', { count: uploading })
                : t('upload')}
            </Button>
          </>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div
          className="border-border flex rounded-lg border p-0.5"
          role="radiogroup"
          aria-label={t('filter')}
        >
          {FILTERS.map((f) => (
            <button
              key={f}
              type="button"
              role="radio"
              aria-checked={filter === f}
              onClick={() => setFilter(f)}
              className={cn(
                'rounded-md px-3 py-1 text-sm transition-colors',
                filter === f
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {t(`filters.${f}`)}
            </button>
          ))}
        </div>
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('search')}
          className="max-w-xs"
        />
      </div>

      {!assets ? (
        <Loader2 className="text-muted-foreground size-5 animate-spin" />
      ) : visible.length === 0 ? (
        <Card>
          <CardContent className="text-muted-foreground py-12 text-center text-sm">
            {assets.length === 0 ? t('empty') : t('noMatch')}
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {visible.map((a) => (
            <Card key={a.id} className="overflow-hidden p-0">
              <AssetThumb asset={a} />
              <div className="space-y-2 p-3">
                <div>
                  <p
                    className="text-foreground truncate text-sm font-medium"
                    title={a.name}
                  >
                    {a.name}
                  </p>
                  <p className="text-muted-foreground text-xs">
                    {formatBytes(Number(a.size_bytes))} ·{' '}
                    {new Date(a.created_at).toLocaleDateString(locale, {
                      dateStyle: 'medium',
                    })}
                  </p>
                </div>
                <div className="flex gap-1">
                  <Button
                    size="sm"
                    variant="outline"
                    className="flex-1"
                    onClick={() =>
                      void navigator.clipboard.writeText(a.url).then(
                        () => toast.success(t('linkCopied')),
                        () => toast.error(t('copyFailed'))
                      )
                    }
                  >
                    <Copy className="size-3.5" /> {t('copyLink')}
                  </Button>
                  <a
                    href={a.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={t('open')}
                    className="border-border text-muted-foreground hover:text-foreground inline-flex size-8 items-center justify-center rounded-md border"
                  >
                    <ExternalLink className="size-3.5" />
                  </a>
                  {canWrite && (
                    <button
                      type="button"
                      aria-label={t('delete')}
                      onClick={() => void remove(a)}
                      className="border-border text-muted-foreground hover:text-destructive inline-flex size-8 items-center justify-center rounded-md border"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
