'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { format } from 'date-fns';
import { toast } from 'sonner';
import { ArrowLeft, ListChecks, Loader2, Plus, Trash2, Users } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { getDateLocale } from '@/i18n/date-locale';
import { useCan } from '@/hooks/use-can';
import { GatedButton } from '@/components/ui/gated-button';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { ListFormDialog } from '@/components/recipient-lists/list-form-dialog';
import { createRecipientList, deleteRecipientList } from '@/lib/recipient-lists/client';
import type { RecipientList } from '@/types';
import { formatNumber } from '@/lib/app-locale';

type ListRow = RecipientList & { member_count: number };

export default function RecipientListsPage() {
  const t = useTranslations('RecipientLists');
  const tGate = useTranslations('GatedButton');
  const dateLocale = getDateLocale(useLocale());
  const router = useRouter();
  const canEdit = useCan('send-messages');

  const [lists, setLists] = useState<ListRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  const load = useCallback(async () => {
    const { data, error: fetchError } = await createClient()
      .from('recipient_lists')
      .select('*, recipient_list_members(count)')
      .order('updated_at', { ascending: false });
    if (fetchError) {
      setError(fetchError.message);
    } else {
      setError(null);
      setLists(
        (data ?? []).map((row) => {
          const { recipient_list_members: members, ...list } = row as RecipientList & {
            recipient_list_members?: { count: number }[];
          };
          return { ...list, member_count: members?.[0]?.count ?? 0 };
        }),
      );
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch
    void load();
  }, [load]);

  async function handleCreate(value: { name: string; description: string }) {
    try {
      const { recipient_list } = await createRecipientList(value);
      setCreateOpen(false);
      toast.success(t('toastCreated'));
      router.push(`/broadcasts/lists/${recipient_list.id}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('toastSaveFailed'));
    }
  }

  async function handleDelete(list: ListRow) {
    if (!window.confirm(t('confirmDelete', { name: list.name }))) return;
    try {
      await deleteRecipientList(list.id);
      setLists((prev) => prev.filter((l) => l.id !== list.id));
      toast.success(t('toastDeleted'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('toastDeleteFailed'));
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Link
            href="/broadcasts"
            className="mb-1 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-3 w-3" />
            {t('backToBroadcasts')}
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">{t('title')}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t('subtitle')}</p>
        </div>
        <GatedButton
          canAct={canEdit}
          gateReason={tGate('reasons.createBroadcasts')}
          onClick={() => setCreateOpen(true)}
          className="bg-primary text-primary-foreground hover:bg-primary/90"
        >
          <Plus className="h-4 w-4" />
          {t('newList')}
        </GatedButton>
      </div>

      {loading ? (
        <div className="flex h-48 items-center justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-primary" />
        </div>
      ) : error ? (
        <div className="flex h-48 flex-col items-center justify-center gap-2">
          <p className="text-sm text-red-700 dark:text-red-400">{error}</p>
          <Button variant="outline" size="sm" onClick={() => void load()}>
            {t('retry')}
          </Button>
        </div>
      ) : lists.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border px-6 py-16 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted">
            <ListChecks className="h-6 w-6 text-muted-foreground" />
          </div>
          <div>
            <p className="text-sm font-medium text-foreground">{t('emptyTitle')}</p>
            <p className="mt-1 max-w-sm text-xs text-muted-foreground">{t('emptyBody')}</p>
          </div>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('columnName')}</TableHead>
                <TableHead className="w-32">{t('columnMembers')}</TableHead>
                <TableHead className="hidden w-44 md:table-cell">{t('columnUpdated')}</TableHead>
                <TableHead className="w-12" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {lists.map((list) => (
                <TableRow
                  key={list.id}
                  className="cursor-pointer"
                  tabIndex={0}
                  onClick={() => router.push(`/broadcasts/lists/${list.id}`)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") router.push(`/broadcasts/lists/${list.id}`);
                  }}
                >
                  <TableCell>
                    <p className="font-medium text-foreground">{list.name}</p>
                    {list.description && (
                      <p className="line-clamp-1 text-xs text-muted-foreground">{list.description}</p>
                    )}
                  </TableCell>
                  <TableCell>
                    <span className="inline-flex items-center gap-1.5 text-sm tabular-nums text-foreground">
                      <Users className="h-3.5 w-3.5 text-muted-foreground" />
                      {formatNumber(list.member_count)}
                    </span>
                  </TableCell>
                  <TableCell className="hidden text-xs text-muted-foreground md:table-cell">
                    {format(new Date(list.updated_at), 'd MMM yyyy, HH:mm', { locale: dateLocale })}
                  </TableCell>
                  <TableCell onClick={(e) => e.stopPropagation()}>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => void handleDelete(list)}
                        aria-label={t('deleteList')}
                        title={t('deleteList')}
                        className="rounded-md p-1.5 text-muted-foreground hover:bg-red-500/10 hover:text-red-500"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <ListFormDialog open={createOpen} onOpenChange={setCreateOpen} onSubmit={handleCreate} />
    </div>
  );
}
