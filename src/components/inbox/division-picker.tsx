"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Check, ChevronDown, Users } from "lucide-react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { useDivisions } from "@/hooks/use-divisions";
import { cn } from "@/lib/utils";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

/** Routes a conversation to a division (migration 075). Hidden while the account has none. */
export function DivisionPicker({
  conversationId,
  divisionId,
  onChange,
}: {
  conversationId: string;
  divisionId: string | null;
  onChange: (conversationId: string, divisionId: string | null) => void;
}) {
  const t = useTranslations("Inbox.divisions");
  const { divisions, nameOf } = useDivisions();
  const [saving, setSaving] = useState(false);

  if (divisions.length === 0) return null;

  async function choose(next: string | null) {
    if (next === divisionId || saving) return;
    setSaving(true);
    const { error } = await createClient()
      .from("conversations")
      .update({ division_id: next })
      .eq("id", conversationId);
    setSaving(false);
    if (error) {
      toast.error(t("updateFailed"));
      return;
    }
    onChange(conversationId, next);
  }

  const label = nameOf(divisionId) ?? t("none");

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn(
          "inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-border bg-card px-2.5 text-xs transition-colors hover:bg-muted data-popup-open:bg-muted",
          divisionId ? "text-foreground" : "text-muted-foreground",
        )}
        aria-label={t("label")}
        title={label}
        disabled={saving}
      >
        <Users className="size-3.5 text-muted-foreground" />
        {/* The thread header is narrow next to the list and contact panel:
            show the name only on very wide screens (tooltip otherwise). */}
        <span className="hidden max-w-28 truncate 2xl:inline">{label}</span>
        <ChevronDown className="size-3 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="border-border bg-popover">
        {divisions.map((d) => (
          <DropdownMenuItem
            key={d.id}
            onClick={() => void choose(d.id)}
            className={cn("text-sm", d.id === divisionId ? "text-primary" : "text-popover-foreground")}
          >
            <span className="flex-1 truncate">{d.name}</span>
            {d.id === divisionId && <Check className="ml-2 h-3 w-3" />}
          </DropdownMenuItem>
        ))}
        {divisionId && (
          <>
            <DropdownMenuSeparator className="bg-border" />
            <DropdownMenuItem onClick={() => void choose(null)} className="text-sm text-muted-foreground">
              {t("clear")}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
