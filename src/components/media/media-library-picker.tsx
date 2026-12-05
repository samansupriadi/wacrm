'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { FileText, Loader2, Video } from 'lucide-react';

import { useAuth } from '@/hooks/use-auth';
import { formatBytes, listLibrary, type MediaAsset } from '@/lib/media/library';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

/** Pick an asset from the account's media library. */
export function MediaLibraryPicker({
  open,
  onOpenChange,
  onSelect,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (asset: MediaAsset) => void;
}) {
  const t = useTranslations('Media');
  const { accountId } = useAuth();
  const [assets, setAssets] = useState<MediaAsset[] | null>(null);
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!open || !accountId) return;
    // Reset to the loading state each time the picker opens.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setAssets(null);
    listLibrary(accountId)
      .then(setAssets)
      .catch(() => setAssets([]));
  }, [open, accountId]);

  const visible = (assets ?? []).filter((a) =>
    a.name.toLowerCase().includes(query.trim().toLowerCase())
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t('pickerTitle')}</DialogTitle>
        </DialogHeader>
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('search')}
        />
        <div className="max-h-[60vh] overflow-y-auto">
          {!assets ? (
            <Loader2 className="text-muted-foreground m-4 size-5 animate-spin" />
          ) : visible.length === 0 ? (
            <p className="text-muted-foreground p-4 text-sm">
              {t('pickerEmpty')}
            </p>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {visible.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => {
                    onSelect(a);
                    onOpenChange(false);
                  }}
                  className={cn(
                    'border-border bg-card hover:border-primary overflow-hidden rounded-lg border text-left transition-colors'
                  )}
                >
                  <AssetThumb asset={a} />
                  <div className="p-2">
                    <p className="text-foreground truncate text-xs font-medium">
                      {a.name}
                    </p>
                    <p className="text-muted-foreground text-[11px]">
                      {formatBytes(a.size_bytes)}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function AssetThumb({
  asset,
  className,
}: {
  asset: MediaAsset;
  className?: string;
}) {
  if (asset.kind === 'image') {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- user media on Supabase; no image optimizer needed
      <img
        src={asset.url}
        alt={asset.name}
        loading="lazy"
        className={cn('bg-muted aspect-video w-full object-cover', className)}
      />
    );
  }
  const Icon = asset.kind === 'video' ? Video : FileText;
  return (
    <div
      className={cn(
        'bg-muted text-muted-foreground flex aspect-video w-full items-center justify-center',
        className
      )}
    >
      <Icon className="size-8" />
    </div>
  );
}
