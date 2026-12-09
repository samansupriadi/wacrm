"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  CONVERSATION_SELECT,
  matchesContactFilters,
  normalizeConversations,
} from "@/lib/inbox/conversations";
import {
  applyInboxFilter,
  isAwaitingReply,
  sessionWindow,
  splitDuration,
  type InboxFilter,
} from "@/lib/inbox/inbox-filters";
import { cn } from "@/lib/utils";
import type { Conversation, Tag } from "@/types";
import { Search, ChevronDown, X, Clock } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { useLocale, useTranslations } from "next-intl";
import { getDateLocale } from "@/i18n/date-locale";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ScrollArea } from "@/components/ui/scroll-area";
import { ChannelIcon } from "@/components/channels/channel-icon";
import { useContactMask } from "@/hooks/use-contact-mask";
import { useDivisions } from "@/hooks/use-divisions";
import { SavedViewsMenu } from "@/components/inbox/saved-views-menu";
import type { SavedViewFilters } from "@/lib/inbox/saved-views";

interface ConversationListProps {
  activeConversationId: string | null;
  onSelect: (conversation: Conversation) => void;
  conversations: Conversation[];
  onConversationsLoaded: (conversations: Conversation[]) => void;
  /**
   * Increment to force the fetch effect below to refire. The parent
   * bumps this on realtime reconnect / tab visibility → visible so the
   * list catches up on any events sent while the WS was disconnected
   * or the tab was throttled. Optional so existing callers keep working.
   */
  resyncToken?: number;
  /** Active list filter; owned by the page (it lives in the URL). */
  filter?: InboxFilter;
  onFilterChange?: (filter: InboxFilter) => void;
}

export function ConversationList({
  activeConversationId,
  onSelect,
  conversations,
  onConversationsLoaded,
  resyncToken = 0,
  filter = "all",
  onFilterChange,
}: ConversationListProps) {
  const t = useTranslations("Inbox.conversationList");
  
  const FILTER_OPTIONS: { label: string; value: InboxFilter }[] = useMemo(() => [
    { label: t("filterAll"), value: "all" },
    { label: t("filterUnread"), value: "unread" },
    { label: t("filterWaiting"), value: "waiting" },
    { label: t("filterUnassigned"), value: "unassigned" },
    { label: t("filterExpiring"), value: "expiring" },
    { label: t("filterExpired"), value: "expired" },
    { label: t("filterOpen"), value: "open" },
    { label: t("filterPending"), value: "pending" },
    { label: t("filterClosed"), value: "closed" },
  ], [t]);

  const [search, setSearch] = useState("");
  const setFilter = useCallback(
    (next: InboxFilter) => onFilterChange?.(next),
    [onFilterChange],
  );
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);
  const [loading, setLoading] = useState(true);
  // Contact-based filters (issue #272). Tags use OR logic (a conversation
  // matches if its contact carries any selected tag), consistent with
  // Broadcast audience filtering. Company is an exact match on the field.
  const [tags, setTags] = useState<Tag[]>([]);
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>([]);
  const [selectedCompany, setSelectedCompany] = useState<string | null>(null);
  // Division filter (migration 075): null = all, "none" = no division.
  const [selectedDivision, setSelectedDivision] = useState<string | null>(null);
  const { divisions, nameOf: divisionName } = useDivisions();

  // Keep the latest callback in a ref so the fetch effect below can
  // have a stable, empty-dep identity. Previously the fetch useCallback
  // depended on `onConversationsLoaded`, which depends on the parent's
  // `deepLinkConvId` — so every URL change (including one the parent
  // triggered via router.replace after a click) caused a fresh
  // conversations fetch. That extra refetch was the trigger for the
  // deep-link auto-select running a second time and wiping the active
  // thread's messages.
  // Mutation lives in an effect (not render) per React 19's refs rule;
  // the fetch runs once on mount so it's fine to read the slightly
  // older value — the very next render updates the ref for any
  // subsequent async completion.
  const onConversationsLoadedRef = useRef(onConversationsLoaded);
  useEffect(() => {
    onConversationsLoadedRef.current = onConversationsLoaded;
  });

  useEffect(() => {
    const supabase = createClient();
    let cancelled = false;

    (async () => {
      const { data, error } = await supabase
        .from("conversations")
        .select(CONVERSATION_SELECT)
        .order("last_message_at", { ascending: false });

      if (cancelled) return;

      if (error) {
        // Supabase errors have non-enumerable properties — log fields explicitly
        console.error("Failed to fetch conversations:", {
          message: error.message,
          details: error.details,
          hint: error.hint,
          code: error.code,
        });
        setLoading(false);
        return;
      }

      onConversationsLoadedRef.current(normalizeConversations(data ?? []));
      setLoading(false);
    })();

    return () => {
      cancelled = true;
    };
    // `resyncToken` is included so the parent can force a refetch when
    // the realtime channel reconnects or the tab regains focus — catches
    // up on any events sent while the WS was disconnected or throttled.
  }, [resyncToken]);

  // Tag definitions for the filter picker — loaded once so labels/colours
  // stay stable regardless of which conversations happen to be loaded.
  useEffect(() => {
    const supabase = createClient();
    let cancelled = false;
    (async () => {
      const { data } = await supabase.from("tags").select("*").order("name");
      if (!cancelled && data) setTags(data as Tag[]);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Company options are derived from the loaded conversations — there's no
  // separate companies table, and only companies with a live conversation
  // are worth offering as an inbox filter.
  const companies = useMemo(() => {
    const set = new Set<string>();
    for (const c of conversations) {
      const co = c.contact?.company?.trim();
      if (co) set.add(co);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [conversations]);

  const tagsById = useMemo(() => {
    const m = new Map<string, Tag>();
    for (const t of tags) m.set(t.id, t);
    return m;
  }, [tags]);

  // Masked members (migration 075) can't search by number either, or
  // the search box would confirm a number they cannot see.
  const { masked } = useContactMask();
  const filtered = useMemo(() => {
    let result = applyInboxFilter(conversations, filter, now);

    // Contact-based filters (tags via OR logic, exact company match).
    if (selectedTagIds.length > 0 || selectedCompany !== null) {
      result = result.filter((c) =>
        matchesContactFilters(c, {
          tagIds: selectedTagIds,
          company: selectedCompany,
        })
      );
    }

    if (selectedDivision) {
      result = result.filter((c) =>
        selectedDivision === "none" ? !c.division_id : c.division_id === selectedDivision
      );
    }

    if (search.trim()) {
      const q = search.toLowerCase();
      result = result.filter((c) => {
        const name = c.contact?.name?.toLowerCase() ?? "";
        const phone = masked ? "" : (c.contact?.phone?.toLowerCase() ?? "");
        const lastMsg = c.last_message_text?.toLowerCase() ?? "";
        return name.includes(q) || phone.includes(q) || lastMsg.includes(q);
      });
    }

    return result;
  }, [conversations, filter, now, search, selectedTagIds, selectedCompany, selectedDivision, masked]);

  const toggleTag = useCallback((id: string) => {
    setSelectedTagIds((prev) =>
      prev.includes(id) ? prev.filter((t) => t !== id) : [...prev, id]
    );
  }, []);

  const clearContactFilters = useCallback(() => {
    setSelectedTagIds([]);
    setSelectedCompany(null);
    setSelectedDivision(null);
  }, []);

  const currentView = useMemo<SavedViewFilters>(
    () => ({ filter, tagIds: selectedTagIds, company: selectedCompany, division: selectedDivision }),
    [filter, selectedTagIds, selectedCompany, selectedDivision]
  );

  const applyView = useCallback((v: SavedViewFilters) => {
    setFilter(v.filter);
    setSelectedTagIds(v.tagIds);
    setSelectedCompany(v.company);
    setSelectedDivision(v.division);
  }, [setFilter]);

  // Queue counters for the footer (across all loaded conversations,
  // independent of the active filters).
  const queue = useMemo(() => {
    let unassigned = 0;
    let waiting = 0;
    for (const c of conversations) {
      if (c.status === "open" && !c.assigned_agent_id) unassigned++;
      if (isAwaitingReply(c)) waiting++;
    }
    return { unassigned, waiting };
  }, [conversations]);

  const hasContactFilters =
    selectedTagIds.length > 0 || selectedCompany !== null || selectedDivision !== null;

  const handleSearchChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      setSearch(e.target.value);
    },
    []
  );

  const handleSelect = useCallback(
    (conv: Conversation) => {
      onSelect(conv);
    },
    [onSelect]
  );

  const activeFilter = FILTER_OPTIONS.find((o) => o.value === filter);

  return (
    // w-full on mobile so the list occupies the whole viewport when it's
    // the single pane showing; fixed 320px on desktop where it shares the
    // row with the thread + contact sidebar.
    <div className="flex h-full w-full flex-col border-r border-border bg-card lg:w-76">
      {/* Search + Filter */}
      <div className="space-y-2 border-b border-border px-3 pb-2 pt-3">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={handleSearchChange}
            placeholder={t("searchPlaceholder")}
            className="h-9 border-border bg-background pl-9 text-sm text-foreground placeholder-muted-foreground"
          />
        </div>

        <div className="-mx-1 flex items-center gap-0.5 overflow-x-auto [scrollbar-width:none]">
          <SavedViewsMenu current={currentView} onApply={applyView} />
          {/* The module panel lists these queues on desktop. */}
          <DropdownMenu>
            <DropdownMenuTrigger className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-2 text-xs text-muted-foreground hover:bg-muted hover:text-foreground lg:hidden">
                {activeFilter?.label ?? t("filterAll")}
                <ChevronDown className="h-3 w-3" />
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="start"
              className="border-border bg-popover"
            >
              {FILTER_OPTIONS.map((opt) => (
                <DropdownMenuItem
                  key={opt.value}
                  onClick={() => setFilter(opt.value)}
                  className={cn(
                    "text-sm",
                    filter === opt.value
                      ? "font-medium text-foreground"
                      : "text-popover-foreground"
                  )}
                >
                  {opt.label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          {tags.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger
                className={cn(
                  "inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-2 text-xs hover:bg-muted",
                  selectedTagIds.length > 0
                    ? "font-medium text-foreground"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {t("tags")}
                {selectedTagIds.length > 0 && (
                  <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                    {selectedTagIds.length}
                  </span>
                )}
                <ChevronDown className="h-3 w-3" />
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="start"
                className="max-h-64 w-56 border-border bg-popover"
              >
                {tags.map((t) => (
                  <DropdownMenuCheckboxItem
                    key={t.id}
                    checked={selectedTagIds.includes(t.id)}
                    onCheckedChange={() => toggleTag(t.id)}
                    className="text-sm text-popover-foreground"
                  >
                    <span className="flex items-center gap-2">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: t.color }}
                      />
                      <span className="truncate">{t.name}</span>
                    </span>
                  </DropdownMenuCheckboxItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}

          {companies.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger
                className={cn(
                  "inline-flex h-7 max-w-40 shrink-0 items-center gap-1 rounded-md px-2 text-xs hover:bg-muted",
                  selectedCompany
                    ? "font-medium text-foreground"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <span className="truncate">{selectedCompany ?? t("company")}</span>
                <ChevronDown className="h-3 w-3 shrink-0" />
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="start"
                className="max-h-64 w-56 border-border bg-popover"
              >
                <DropdownMenuItem
                  onClick={() => setSelectedCompany(null)}
                  className={cn(
                    "text-sm",
                    selectedCompany === null
                      ? "text-primary"
                      : "text-popover-foreground"
                  )}
                >
                  {t("allCompanies")}
                </DropdownMenuItem>
                {companies.map((co) => (
                  <DropdownMenuItem
                    key={co}
                    onClick={() => setSelectedCompany(co)}
                    className={cn(
                      "text-sm",
                      selectedCompany === co
                        ? "text-primary"
                        : "text-popover-foreground"
                    )}
                  >
                    <span className="truncate">{co}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}

          {divisions.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger
                className={cn(
                  "inline-flex h-7 max-w-40 shrink-0 items-center gap-1 rounded-md px-2 text-xs hover:bg-muted",
                  selectedDivision
                    ? "font-medium text-foreground"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <span className="truncate">
                  {selectedDivision === "none"
                    ? t("noDivision")
                    : (divisionName(selectedDivision) ?? t("division"))}
                </span>
                <ChevronDown className="h-3 w-3 shrink-0" />
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="start"
                className="max-h-64 w-56 border-border bg-popover"
              >
                {[
                  { id: null, label: t("allDivisions") },
                  { id: "none", label: t("noDivision") },
                  ...divisions.map((d) => ({ id: d.id, label: d.name })),
                ].map((opt) => (
                  <DropdownMenuItem
                    key={opt.id ?? "all"}
                    onClick={() => setSelectedDivision(opt.id)}
                    className={cn(
                      "text-sm",
                      selectedDivision === opt.id ? "text-primary" : "text-popover-foreground"
                    )}
                  >
                    <span className="truncate">{opt.label}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>

        {hasContactFilters && (
          <div className="flex flex-wrap items-center gap-1">
            {selectedTagIds.map((id) => {
              const tag = tagsById.get(id);
              return (
                <button
                  key={id}
                  onClick={() => toggleTag(id)}
                  className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] text-foreground hover:bg-muted/70"
                >
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: tag?.color ?? "var(--muted-foreground)" }}
                  />
                  <span className="max-w-24 truncate">{tag?.name ?? t("tags")}</span>
                  <X className="h-3 w-3" />
                </button>
              );
            })}
            {selectedDivision && (
              <button
                onClick={() => setSelectedDivision(null)}
                className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] text-foreground hover:bg-muted/70"
              >
                <span className="max-w-24 truncate">
                  {selectedDivision === "none" ? t("noDivision") : divisionName(selectedDivision)}
                </span>
                <X className="h-3 w-3" />
              </button>
            )}
            {selectedCompany && (
              <button
                onClick={() => setSelectedCompany(null)}
                className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] text-foreground hover:bg-muted/70"
              >
                <span className="max-w-24 truncate">{selectedCompany}</span>
                <X className="h-3 w-3" />
              </button>
            )}
            <button
              onClick={clearContactFilters}
              className="px-1 text-[11px] text-muted-foreground hover:text-foreground"
            >
              {t("clearAll")}
            </button>
          </div>
        )}
      </div>

      {/* Conversation Items.
          `min-h-0` is load-bearing: a flex child defaults to
          min-height:auto, so without it this ScrollArea grows to fit
          every conversation instead of shrinking to the remaining
          space — the list then overflows and gets clipped by the
          parent's overflow-hidden with no scrollbar (issue #229). */}
      <ScrollArea className="min-h-0 flex-1">
        {loading ? (
          <div className="flex items-center justify-center py-12">
            <div className="h-5 w-5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-4 py-12 text-center">
            <p className="text-sm text-muted-foreground">{t("noConversations")}</p>
          </div>
        ) : (
          <div className="flex flex-col">
            {filtered.map((conv) => (
              <ConversationItem
                key={conv.id}
                conversation={conv}
                isActive={conv.id === activeConversationId}
                onSelect={handleSelect}
                now={now}
                t={t}
              />
            ))}
          </div>
        )}
      </ScrollArea>

      {/* Queue counters: click to jump to the matching filter. */}
      {!loading && (
        <div className="flex items-center gap-3 border-t border-border px-3 py-2 text-xs text-muted-foreground">
          <button
            type="button"
            onClick={() => applyView({ filter: "unassigned", tagIds: [], company: null, division: null })}
            className={cn("hover:text-foreground", queue.unassigned > 0 && "font-medium text-amber-700 dark:text-amber-400")}
          >
            {t("queueUnassigned", { count: queue.unassigned })}
          </button>
          <button
            type="button"
            onClick={() => applyView({ filter: "waiting", tagIds: [], company: null, division: null })}
            className="hover:text-foreground"
          >
            {t("queueWaiting", { count: queue.waiting })}
          </button>
        </div>
      )}
    </div>
  );
}

interface ConversationItemProps {
  conversation: Conversation;
  isActive: boolean;
  onSelect: (conversation: Conversation) => void;
  now: number;
  t: ReturnType<typeof useTranslations>;
}

/**
 * Small pill for the 24 h reply window. Only shown on chats that are still
 * open and where the customer actually wrote — broadcast-only threads (no
 * inbound yet) would otherwise all read "expired" and drown the signal.
 */
function SessionPill({
  conversation,
  now,
  t,
}: {
  conversation: Conversation;
  now: number;
  t: ReturnType<typeof useTranslations>;
}) {
  if (conversation.status === "closed" || !conversation.last_inbound_at) return null;
  const win = sessionWindow(conversation.last_inbound_at, now);
  if (win.state === "open") return null;
  if (win.state === "expiring") {
    const { hours, minutes } = splitDuration(win.msLeft);
    const left = hours > 0 ? t("sessionLeftHm", { hours, minutes }) : t("sessionLeftM", { minutes });
    return (
      <span
        className="inline-flex shrink-0 items-center gap-1 rounded bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-amber-700 dark:text-amber-400"
        title={t("sessionExpiringTitle")}
      >
        <Clock className="h-2.5 w-2.5" />
        {left}
      </span>
    );
  }
  return (
    <span
      className="inline-flex shrink-0 items-center rounded bg-red-500/10 px-1.5 py-0.5 text-[10px] text-red-700 dark:text-red-400"
      title={t("sessionExpiredTitle")}
    >
      {t("sessionExpired")}
    </span>
  );
}

/** Third row: who has it, Qontak-style ("Belum ditugaskan" / "Selesai"). */
function QueueLabel({
  conversation,
  t,
}: {
  conversation: Conversation;
  t: ReturnType<typeof useTranslations>;
}) {
  if (conversation.status === "closed") {
    return <p className="mt-1 text-[11px] text-muted-foreground">{t("rowClosed")}</p>;
  }
  if (conversation.status === "pending") {
    return <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-400">{t("rowPending")}</p>;
  }
  if (!conversation.assigned_agent_id) {
    return <p className="mt-1 text-[11px] font-medium text-amber-700 dark:text-amber-400">{t("rowUnassigned")}</p>;
  }
  return null;
}

function ConversationItem({
  conversation,
  isActive,
  onSelect,
  now,
  t,
}: ConversationItemProps) {
  const dateLocale = getDateLocale(useLocale());
  const { handle } = useContactMask();
  const contact = conversation.contact;
  const displayName =
    contact?.name ||
    (contact ? handle(contact) : "") ||
    (conversation.channel && conversation.channel !== "whatsapp"
      ? t(`channelUser.${conversation.channel}`)
      : t("unknown"));
  const initials = displayName.charAt(0).toUpperCase();

  const handleClick = useCallback(() => {
    onSelect(conversation);
  }, [onSelect, conversation]);

  const timeAgo = conversation.last_message_at
    ? formatDistanceToNow(new Date(conversation.last_message_at), {
        locale: dateLocale,
        addSuffix: false,
      })
    : "";

  return (
    <button
      onClick={handleClick}
      className={cn(
        "relative flex w-full items-start gap-3 border-b border-border/60 px-3 py-3 text-left transition-colors hover:bg-muted/50",
        isActive && "bg-muted before:absolute before:inset-y-0 before:left-0 before:w-0.5 before:bg-primary"
      )}
    >
      {/* Avatar */}
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-muted text-sm font-medium text-foreground">
        {contact?.avatar_url ? (
          <img
            src={contact.avatar_url}
            alt={displayName}
            className="h-10 w-10 rounded-full object-cover"
          />
        ) : (
          initials
        )}
      </div>

      {/* Content */}
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <span className="flex min-w-0 items-center gap-1.5">
            {conversation.channel && conversation.channel !== "whatsapp" && (
              <ChannelIcon channel={conversation.channel} label={conversation.channel} />
            )}
            <span className="truncate text-sm font-medium text-foreground">
              {displayName}
            </span>
          </span>
          <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">{timeAgo}</span>
        </div>
        <div className="mt-0.5 flex items-center justify-between gap-2">
          <p className="truncate text-xs text-muted-foreground">
            {conversation.last_message_text || t("noMessagesYet")}
          </p>
          <div className="flex shrink-0 items-center gap-1.5">
            <SessionPill conversation={conversation} now={now} t={t} />
            {conversation.unread_count > 0 && (
              <span className="flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-primary px-1 text-[10px] font-medium tabular-nums text-primary-foreground">
                {conversation.unread_count}
              </span>
            )}
          </div>
        </div>
        <QueueLabel conversation={conversation} t={t} />
      </div>
    </button>
  );
}
