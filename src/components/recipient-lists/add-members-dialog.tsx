'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { FileText, Loader2, Plus, Search, Tags, Upload, UserPlus } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import { fetchTaggedContactIds } from '@/lib/broadcast-audience';
import { parseBroadcastCsv } from '@/lib/broadcast-csv';
import { upsertCsvContacts, type CsvContactRow } from '@/lib/contacts/upsert-csv-contacts';
import { addRecipientListMembers } from '@/lib/recipient-lists/client';
import { searchPattern } from '@/lib/recipient-lists/search';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { Contact, Tag } from '@/types';
import { formatNumber } from '@/lib/app-locale';

type Mode = 'tags' | 'csv' | 'search';

interface AddMembersDialogProps {
  listId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called after contacts were added so the page can refresh. */
  onAdded: () => void;
}

const SEARCH_LIMIT = 20;

export function AddMembersDialog({ listId, open, onOpenChange, onAdded }: AddMembersDialogProps) {
  const t = useTranslations('RecipientLists.add');
  const tCsv = useTranslations('Broadcasts.sending');
  const { accountId } = useAuth();

  const [mode, setMode] = useState<Mode>('tags');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  // Tags
  const [tags, setTags] = useState<Tag[]>([]);
  const [tagIds, setTagIds] = useState<string[]>([]);

  // CSV
  const csvInputRef = useRef<HTMLInputElement>(null);
  const [csvRows, setCsvRows] = useState<CsvContactRow[]>([]);
  const [csvName, setCsvName] = useState<string | null>(null);

  // Manual search
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Contact[]>([]);
  const [searching, setSearching] = useState(false);
  const [addedIds, setAddedIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void createClient()
      .from('tags')
      .select('*')
      .order('name')
      .then(({ data }) => {
        if (!cancelled) setTags((data as Tag[]) ?? []);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  // Debounced contact search.
  useEffect(() => {
    if (!open || mode !== 'search') return;
    const pattern = searchPattern(query);
    if (!pattern) {
      setResults([]);
      return;
    }
    let cancelled = false;
    const id = window.setTimeout(async () => {
      setSearching(true);
      const { data } = await createClient()
        .from('contacts')
        .select('*')
        .or(`name.ilike.${pattern},phone.ilike.${pattern}`)
        .order('name')
        .limit(SEARCH_LIMIT);
      if (!cancelled) {
        setResults((data as Contact[]) ?? []);
        setSearching(false);
      }
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
    };
  }, [open, mode, query]);

  function reset() {
    setTagIds([]);
    setCsvRows([]);
    setCsvName(null);
    setQuery('');
    setResults([]);
    setAddedIds(new Set());
    setProgress(null);
  }

  async function addIds(ids: string[]) {
    if (ids.length === 0) {
      toast.info(t('nothingToAdd'));
      return false;
    }
    const { added, skipped } = await addRecipientListMembers(listId, ids, (done, total) =>
      setProgress({ done, total }),
    );
    toast.success(
      skipped > 0 ? t('addedWithSkipped', { added, skipped }) : t('added', { count: added }),
    );
    onAdded();
    return true;
  }

  async function run(task: () => Promise<boolean>) {
    setBusy(true);
    try {
      if (await task()) {
        reset();
        onOpenChange(false);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('failed'));
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  const addFromTags = () =>
    run(async () => addIds([...(await fetchTaggedContactIds(createClient(), tagIds))]));

  const addFromCsv = () =>
    run(async () => {
      const supabase = createClient();
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session?.user || !accountId) throw new Error(t('notSignedIn'));
      const contacts = await upsertCsvContacts(supabase, csvRows, {
        userId: session.user.id,
        accountId,
        lookupFailed: (error) => tCsv('lookupCsvContactsFailed', { error }),
        createFailed: (error) => tCsv('createCsvContactsFailed', { error }),
      });
      return addIds(contacts.map((c) => c.id));
    });

  async function addOne(contact: Contact) {
    setBusy(true);
    try {
      await addRecipientListMembers(listId, [contact.id]);
      setAddedIds((prev) => new Set(prev).add(contact.id));
      onAdded();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('failed'));
    } finally {
      setBusy(false);
    }
  }

  async function handleCsv(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const result = parseBroadcastCsv(await file.text());
    if (!result.ok) {
      toast.error(result.error === 'missing_phone_column' ? t('csvMissingPhone') : t('csvParseError'));
      setCsvRows([]);
      setCsvName(null);
      return;
    }
    if (result.invalid > 0) toast.warning(t('csvInvalidPhones', { count: result.invalid }));
    setCsvRows(result.contacts);
    setCsvName(file.name);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (busy) return;
        if (!next) reset();
        onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{t('subtitle')}</DialogDescription>
        </DialogHeader>

        <Tabs value={mode} onValueChange={(v) => setMode(v as Mode)}>
          <TabsList className="w-full">
            <TabsTrigger value="tags">
              <Tags className="mr-1.5 h-4 w-4" /> {t('tabTags')}
            </TabsTrigger>
            <TabsTrigger value="csv">
              <Upload className="mr-1.5 h-4 w-4" /> {t('tabCsv')}
            </TabsTrigger>
            <TabsTrigger value="search">
              <Search className="mr-1.5 h-4 w-4" /> {t('tabSearch')}
            </TabsTrigger>
          </TabsList>

          <TabsContent value="tags" className="mt-4 space-y-4">
            <p className="text-xs text-muted-foreground">{t('tagsHint')}</p>
            {tags.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('noTags')}</p>
            ) : (
              <div className="flex max-h-48 flex-wrap gap-2 overflow-y-auto">
                {tags.map((tag) => {
                  const selected = tagIds.includes(tag.id);
                  return (
                    <button
                      key={tag.id}
                      type="button"
                      onClick={() =>
                        setTagIds((prev) =>
                          selected ? prev.filter((id) => id !== tag.id) : [...prev, tag.id],
                        )
                      }
                      className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                        selected
                          ? 'border-primary/30 bg-primary/10 text-primary'
                          : 'border-border bg-muted text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      <span className="mr-1.5 h-2 w-2 rounded-full" style={{ backgroundColor: tag.color }} />
                      {tag.name}
                    </button>
                  );
                })}
              </div>
            )}
            <SubmitRow busy={busy} progress={progress} disabled={tagIds.length === 0} onClick={addFromTags} label={t('addFromTags')} />
          </TabsContent>

          <TabsContent value="csv" className="mt-4 space-y-4">
            <p className="text-xs text-muted-foreground">{t('csvHint')}</p>
            <button
              type="button"
              onClick={() => csvInputRef.current?.click()}
              className="flex w-full flex-col items-center gap-2 rounded-lg border border-dashed border-border bg-muted/40 px-4 py-6 text-center hover:border-primary/40"
            >
              {csvName ? (
                <FileText className="h-5 w-5 text-muted-foreground" />
              ) : (
                <Upload className="h-5 w-5 text-muted-foreground" />
              )}
              <span className="text-sm text-foreground">{csvName ?? t('pickCsv')}</span>
              {csvRows.length > 0 && (
                <span className="text-xs text-primary">{t('csvRows', { count: csvRows.length })}</span>
              )}
            </button>
            <input ref={csvInputRef} type="file" accept=".csv,text/csv" className="hidden" onChange={handleCsv} />
            <SubmitRow busy={busy} progress={progress} disabled={csvRows.length === 0} onClick={addFromCsv} label={t('addFromCsv')} />
          </TabsContent>

          <TabsContent value="search" className="mt-4 space-y-3">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('searchPlaceholder')}
                className="pl-9"
              />
            </div>
            <div className="max-h-64 space-y-1 overflow-y-auto">
              {searching ? (
                <Loader2 className="mx-auto my-4 h-5 w-5 animate-spin text-primary" />
              ) : results.length === 0 ? (
                query.trim() && <p className="py-4 text-center text-sm text-muted-foreground">{t('noResults')}</p>
              ) : (
                results.map((c) => {
                  const added = addedIds.has(c.id);
                  return (
                    <div key={c.id} className="flex items-center justify-between gap-3 rounded-lg px-2 py-1.5 hover:bg-muted/50">
                      <div className="min-w-0">
                        <p className="truncate text-sm text-foreground">{c.name || c.phone || '—'}</p>
                        {c.name && c.phone && <p className="truncate text-xs text-muted-foreground">{c.phone}</p>}
                      </div>
                      <Button
                        size="sm"
                        variant={added ? 'ghost' : 'outline'}
                        disabled={busy || added}
                        onClick={() => void addOne(c)}
                        className="h-7 shrink-0 text-xs"
                      >
                        {added ? t('addedOne') : (<><UserPlus className="h-3.5 w-3.5" />{t('addOne')}</>)}
                      </Button>
                    </div>
                  );
                })
              )}
            </div>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}

function SubmitRow({
  busy,
  progress,
  disabled,
  onClick,
  label,
}: {
  busy: boolean;
  progress: { done: number; total: number } | null;
  disabled: boolean;
  onClick: () => void;
  label: string;
}) {
  return (
    <div className="flex items-center justify-end gap-3">
      {busy && progress && (
        <span className="text-xs tabular-nums text-muted-foreground">
          {formatNumber(progress.done)} / {formatNumber(progress.total)}
        </span>
      )}
      <Button onClick={onClick} disabled={disabled || busy}>
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
        {label}
      </Button>
    </div>
  );
}
