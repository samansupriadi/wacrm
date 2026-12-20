'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { format } from 'date-fns';
import { toast } from 'sonner';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Pencil,
  Radio,
  Search,
  Trash2,
  UserMinus,
  UserPlus,
  Users,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { getDateLocale } from '@/i18n/date-locale';
import { useCan } from '@/hooks/use-can';
import { GatedButton } from '@/components/ui/gated-button';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { ListFormDialog } from '@/components/recipient-lists/list-form-dialog';
import { AddMembersDialog } from '@/components/recipient-lists/add-members-dialog';
import {
  deleteRecipientList,
  removeRecipientListMembers,
  updateRecipientList,
} from '@/lib/recipient-lists/client';
import { searchPattern } from '@/lib/recipient-lists/search';
import type { Contact, RecipientList } from '@/types';

const PAGE_SIZE = 50;

interface MemberRow {
  contact_id: string;
  added_at: string;
  contacts: Pick<Contact, 'id' | 'name' | 'phone' | 'email'> | null;
}

export default function RecipientListDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const t = useTranslations('RecipientLists');
  const tGate = useTranslations('GatedButton');
  const dateLocale = getDateLocale(useLocale());
  const canEdit = useCan('send-messages');

  const [list, setList] = useState<RecipientList | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [members, setMembers] = useState<MemberRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [loadingMembers, setLoadingMembers] = useState(true);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [editOpen, setEditOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);
  const [removing, setRemoving] = useState(false);

  const loadList = useCallback(async () => {
    const { data } = await createClient()
      .from('recipient_lists')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (!data) setNotFound(true);
    else setList(data as RecipientList);
  }, [id]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(query);
      setPage(0);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoadingMembers(true);
      const pattern = searchPattern(debouncedQuery);
      let request = createClient()
        .from('recipient_list_members')
        .select('contact_id, added_at, contacts!inner(id, name, phone, email)', { count: 'exact' })
        .eq('list_id', id);
      if (pattern) {
        request = request.or(`name.ilike.${pattern},phone.ilike.${pattern}`, {
          referencedTable: 'contacts',
        });
      }
      const { data, count, error } = await request
        .order('added_at', { ascending: false })
        .order('contact_id')
        .range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1);
      if (cancelled) return;
      if (error) toast.error(error.message);
      setMembers((data as unknown as MemberRow[]) ?? []);
      setTotal(count ?? 0);
      setSelected(new Set());
      setLoadingMembers(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [id, page, debouncedQuery, reloadToken]);

  const refresh = useCallback(() => setReloadToken((n) => n + 1), []);

  async function handleEdit(value: { name: string; description: string }) {
    try {
      await updateRecipientList(id, value);
      setList((prev) => (prev ? { ...prev, ...value } : prev));
      setEditOpen(false);
      toast.success(t('toastSaved'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('toastSaveFailed'));
    }
  }

  async function handleDeleteList() {
    if (!list || !window.confirm(t('confirmDelete', { name: list.name }))) return;
    try {
      await deleteRecipientList(id);
      toast.success(t('toastDeleted'));
      router.push('/broadcasts/lists');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('toastDeleteFailed'));
    }
  }

  async function removeMembers(contactIds: string[]) {
    if (contactIds.length === 0) return;
    if (!window.confirm(t('detail.confirmRemove', { count: contactIds.length }))) return;
    setRemoving(true);
    try {
      const removed = await removeRecipientListMembers(id, contactIds);
      toast.success(t('detail.toastRemoved', { count: removed }));
      // Step back if the current page just emptied.
      if (members.length === contactIds.length && page > 0) setPage((p) => p - 1);
      else refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('detail.toastRemoveFailed'));
    } finally {
      setRemoving(false);
    }
  }

  function toggle(contactId: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(contactId)) next.delete(contactId);
      else next.add(contactId);
      return next;
    });
  }

  const allOnPageSelected = members.length > 0 && members.every((m) => selected.has(m.contact_id));
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));

  if (notFound) {
    return (
      <div className="flex h-64 flex-col items-center justify-center gap-3">
        <p className="text-sm text-muted-foreground">{t('detail.notFound')}</p>
        <Link href="/broadcasts/lists" className="text-sm text-primary hover:underline">
          {t('detail.backToLists')}
        </Link>
      </div>
    );
  }

  if (!list) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <Link
            href="/broadcasts/lists"
            className="mb-1 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-3 w-3" />
            {t('detail.backToLists')}
          </Link>
          <h1 className="truncate text-2xl font-semibold tracking-tight text-foreground">{list.name}</h1>
          {list.description && (
            <p className="mt-1 text-sm text-muted-foreground">{list.description}</p>
          )}
          <p className="mt-2 inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <Users className="h-3.5 w-3.5" />
            {t('detail.memberCount', { count: total })}
            {debouncedQuery.trim() && ` · ${t('detail.filtered')}`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canEdit && (
            <>
              <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}>
                <Pencil className="h-3.5 w-3.5" />
                {t('detail.edit')}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void handleDeleteList()}
                className="text-red-500 hover:text-red-500"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {t('deleteList')}
              </Button>
            </>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={() => router.push(`/broadcasts/new?list=${list.id}`)}
          >
            <Radio className="h-3.5 w-3.5" />
            {t('detail.sendBroadcast')}
          </Button>
          <GatedButton
            size="sm"
            canAct={canEdit}
            gateReason={tGate('reasons.createBroadcasts')}
            onClick={() => setAddOpen(true)}
            className="bg-primary text-primary-foreground hover:bg-primary/90"
          >
            <UserPlus className="h-3.5 w-3.5" />
            {t('detail.addContacts')}
          </GatedButton>
        </div>
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-xs">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('detail.searchPlaceholder')}
            className="pl-9"
          />
        </div>
        {canEdit && selected.size > 0 && (
          <Button
            variant="outline"
            size="sm"
            disabled={removing}
            onClick={() => void removeMembers([...selected])}
            className="text-red-500 hover:text-red-500"
          >
            {removing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <UserMinus className="h-3.5 w-3.5" />}
            {t('detail.removeSelected', { count: selected.size })}
          </Button>
        )}
      </div>

      <div className="overflow-hidden rounded-xl border border-border bg-card">
        {loadingMembers ? (
          <div className="flex h-40 items-center justify-center">
            <Loader2 className="h-5 w-5 animate-spin text-primary" />
          </div>
        ) : members.length === 0 ? (
          <div className="flex h-40 flex-col items-center justify-center gap-1 px-6 text-center">
            <p className="text-sm text-foreground">
              {debouncedQuery.trim() ? t('detail.noMatches') : t('detail.emptyTitle')}
            </p>
            {!debouncedQuery.trim() && (
              <p className="text-xs text-muted-foreground">{t('detail.emptyBody')}</p>
            )}
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                {canEdit && (
                  <TableHead className="w-10">
                    <Checkbox
                      checked={allOnPageSelected}
                      onCheckedChange={() =>
                        setSelected(
                          allOnPageSelected ? new Set() : new Set(members.map((m) => m.contact_id)),
                        )
                      }
                      aria-label={t('detail.selectPage')}
                    />
                  </TableHead>
                )}
                <TableHead>{t('detail.columnContact')}</TableHead>
                <TableHead className="hidden md:table-cell">{t('detail.columnPhone')}</TableHead>
                <TableHead className="hidden w-44 lg:table-cell">{t('detail.columnAdded')}</TableHead>
                {canEdit && <TableHead className="w-12" />}
              </TableRow>
            </TableHeader>
            <TableBody>
              {members.map((m) => (
                <TableRow key={m.contact_id}>
                  {canEdit && (
                    <TableCell>
                      <Checkbox
                        checked={selected.has(m.contact_id)}
                        onCheckedChange={() => toggle(m.contact_id)}
                        aria-label={t('detail.selectContact', {
                          name: m.contacts?.name || m.contacts?.phone || '',
                        })}
                      />
                    </TableCell>
                  )}
                  <TableCell>
                    <p className="font-medium text-foreground">
                      {m.contacts?.name || m.contacts?.phone || '—'}
                    </p>
                    {m.contacts?.phone && (
                      <p className="text-xs text-muted-foreground md:hidden">{m.contacts.phone}</p>
                    )}
                  </TableCell>
                  <TableCell className="hidden text-sm text-muted-foreground md:table-cell">
                    {m.contacts?.phone || '—'}
                  </TableCell>
                  <TableCell className="hidden text-xs text-muted-foreground lg:table-cell">
                    {format(new Date(m.added_at), 'd MMM yyyy, HH:mm', { locale: dateLocale })}
                  </TableCell>
                  {canEdit && (
                    <TableCell>
                      <button
                        type="button"
                        disabled={removing}
                        onClick={() => void removeMembers([m.contact_id])}
                        aria-label={t('detail.removeOne')}
                        title={t('detail.removeOne')}
                        className="rounded-md p-1.5 text-muted-foreground hover:bg-red-500/10 hover:text-red-500"
                      >
                        <UserMinus className="h-4 w-4" />
                      </button>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>

      {pageCount > 1 && (
        <div className="flex items-center justify-end gap-2 text-xs text-muted-foreground">
          <span className="tabular-nums">{t('detail.page', { page: page + 1, total: pageCount })}</span>
          <Button
            variant="outline"
            size="sm"
            disabled={page === 0}
            onClick={() => setPage((p) => p - 1)}
            aria-label={t('detail.previous')}
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={page + 1 >= pageCount}
            onClick={() => setPage((p) => p + 1)}
            aria-label={t('detail.next')}
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      )}

      <ListFormDialog
        open={editOpen}
        onOpenChange={setEditOpen}
        initial={{ name: list.name, description: list.description }}
        onSubmit={handleEdit}
      />
      <AddMembersDialog listId={id} open={addOpen} onOpenChange={setAddOpen} onAdded={refresh} />
    </div>
  );
}
