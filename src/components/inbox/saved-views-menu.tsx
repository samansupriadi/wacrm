"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Bookmark, Check, Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import {
  VIEW_NAME_MAX,
  VIEWS_MAX,
  normalizeViewFilters,
  sameViewFilters,
  type SavedView,
  type SavedViewFilters,
} from "@/lib/inbox/saved-views";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

interface Props {
  current: SavedViewFilters;
  onApply: (filters: SavedViewFilters) => void;
}

/** Inbox → saved views (migration 078): the user's named filter combinations. */
export function SavedViewsMenu({ current, onApply }: Props) {
  const t = useTranslations("Inbox.views");
  const [views, setViews] = useState<SavedView[]>([]);
  const [version, setVersion] = useState(0);
  const [saveOpen, setSaveOpen] = useState(false);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    createClient()
      .from("inbox_views")
      .select("id, name, filters")
      .order("created_at")
      .then(({ data }) => {
        if (cancelled) return;
        setViews(
          ((data as { id: string; name: string; filters: unknown }[] | null) ?? []).map((v) => ({
            id: v.id,
            name: v.name,
            filters: normalizeViewFilters(v.filters),
          })),
        );
      });
    return () => {
      cancelled = true;
    };
  }, [version]);

  const active = views.find((v) => sameViewFilters(v.filters, current));

  async function save() {
    setSaving(true);
    const res = await fetch("/api/inbox/views", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, filters: current }),
    });
    const json = (await res.json().catch(() => ({}))) as { error?: string };
    setSaving(false);
    if (!res.ok) {
      toast.error(json.error ?? t("saveFailed"));
      return;
    }
    toast.success(t("saved"));
    setSaveOpen(false);
    setName("");
    setVersion((v) => v + 1);
  }

  async function remove(view: SavedView) {
    if (!window.confirm(t("deleteConfirm", { name: view.name }))) return;
    const res = await fetch(`/api/inbox/views/${view.id}`, { method: "DELETE" });
    if (!res.ok) {
      toast.error(t("deleteFailed"));
      return;
    }
    setVersion((v) => v + 1);
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          className={cn(
            "inline-flex h-7 max-w-40 shrink-0 items-center gap-1 rounded-md px-2 text-xs hover:bg-muted",
            active ? "font-medium text-foreground" : "text-muted-foreground hover:text-foreground",
          )}
          aria-label={t("title")}
        >
          <Bookmark className="h-3 w-3 shrink-0" />
          <span className="truncate">{active?.name ?? t("title")}</span>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="max-h-72 w-60 border-border bg-popover">
          {views.length === 0 && (
            <p className="px-2 py-1.5 text-xs text-muted-foreground">{t("empty")}</p>
          )}
          {views.map((view) => (
            <DropdownMenuItem
              key={view.id}
              onClick={() => onApply(view.filters)}
              className="group flex items-center gap-2 text-sm text-popover-foreground"
            >
              <Check className={cn("h-3.5 w-3.5 shrink-0", active?.id === view.id ? "text-primary" : "invisible")} />
              <span className="min-w-0 flex-1 truncate">{view.name}</span>
              <button
                type="button"
                aria-label={t("delete")}
                onClick={(e) => {
                  e.stopPropagation();
                  void remove(view);
                }}
                className="rounded p-0.5 text-muted-foreground hover:text-red-500"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            disabled={Boolean(active) || views.length >= VIEWS_MAX}
            onClick={() => setSaveOpen(true)}
            className="text-sm text-popover-foreground"
          >
            <Plus className="h-3.5 w-3.5" />
            {views.length >= VIEWS_MAX ? t("limit", { max: VIEWS_MAX }) : t("saveCurrent")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={saveOpen} onOpenChange={setSaveOpen}>
        <DialogContent className="border-border bg-popover sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-popover-foreground">{t("saveTitle")}</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim()) void save();
            }}
          >
            <Input
              autoFocus
              value={name}
              maxLength={VIEW_NAME_MAX}
              placeholder={t("namePlaceholder")}
              onChange={(e) => setName(e.target.value)}
            />
            <p className="mt-2 text-xs text-muted-foreground">{t("saveHint")}</p>
            <DialogFooter className="mt-4">
              <Button type="button" variant="outline" onClick={() => setSaveOpen(false)}>
                {t("cancel")}
              </Button>
              <Button type="submit" disabled={saving || !name.trim()}>
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {t("save")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
