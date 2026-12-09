"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { EyeOff, Loader2, Plus, Trash2, Users } from "lucide-react";

import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { invalidateDivisions } from "@/hooks/use-divisions";
import { invalidateContactMask } from "@/hooks/use-contact-mask";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Card, CardContent } from "@/components/ui/card";
import { SettingsPanelHead } from "./settings-panel-head";

interface DivisionRow {
  id: string;
  name: string;
  mask_contacts: boolean;
  members: string[];
}

interface Member {
  user_id: string;
  full_name: string | null;
  account_role: string;
}

async function api(path: string, method: string, body?: unknown) {
  const res = await fetch(path, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(json.error ?? res.statusText);
  return json;
}

/** Settings → Divisions (migration 075). Admins edit; others see read-only. */
export function DivisionsSettings() {
  const t = useTranslations("Settings.divisions");
  const { accountId, canEditSettings } = useAuth();
  const [rows, setRows] = useState<DivisionRow[] | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [newName, setNewName] = useState("");
  const [newMask, setNewMask] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!accountId) return;
    let cancelled = false;
    const supabase = createClient();
    Promise.all([
      supabase.from("divisions").select("id, name, mask_contacts").order("name"),
      supabase.from("division_members").select("division_id, user_id"),
      supabase
        .from("profiles")
        .select("user_id, full_name, account_role")
        .eq("account_id", accountId)
        .order("full_name"),
    ]).then(([divs, links, profiles]) => {
      if (cancelled) return;
      if (divs.error || links.error) {
        toast.error(t("loadFailed"));
        setRows([]);
        return;
      }
      const byDivision = new Map<string, string[]>();
      for (const l of links.data ?? []) {
        byDivision.set(l.division_id, [...(byDivision.get(l.division_id) ?? []), l.user_id]);
      }
      setRows(
        (divs.data ?? []).map((d) => ({ ...d, members: byDivision.get(d.id) ?? [] })),
      );
      setMembers((profiles.data as Member[]) ?? []);
    });
    return () => {
      cancelled = true;
    };
  }, [accountId, version, t]);

  const refresh = useCallback(() => {
    invalidateDivisions();
    invalidateContactMask();
    setVersion((v) => v + 1);
  }, []);

  async function run(key: string, action: () => Promise<unknown>, success: string) {
    setBusy(key);
    try {
      await action();
      toast.success(success);
      refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("saveFailed"));
    } finally {
      setBusy(null);
    }
  }

  function create() {
    const name = newName.trim();
    if (!name) return;
    void run("create", () => api("/api/divisions", "POST", { name, mask_contacts: newMask }), t("created")).then(
      () => {
        setNewName("");
        setNewMask(false);
      },
    );
  }

  function toggleMember(division: DivisionRow, userId: string, checked: boolean) {
    const next = checked
      ? [...new Set([...division.members, userId])]
      : division.members.filter((id) => id !== userId);
    void run(
      `members-${division.id}`,
      () => api(`/api/divisions/${division.id}/members`, "PUT", { user_ids: next }),
      t("membersSaved"),
    );
  }

  return (
    <section className="max-w-3xl animate-in fade-in-50 duration-200">
      <SettingsPanelHead title={t("title")} description={t("description")} />

      <p className="mb-4 rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
        {t("maskingNote")}
      </p>

      {canEditSettings && (
        <Card className="mb-4">
          <CardContent className="flex flex-col gap-3 pt-6 sm:flex-row sm:items-center">
            <Input
              value={newName}
              maxLength={80}
              placeholder={t("namePlaceholder")}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") create();
              }}
              aria-label={t("namePlaceholder")}
              className="sm:max-w-xs"
            />
            <label className="flex items-center gap-2 text-sm text-muted-foreground">
              <Switch checked={newMask} onCheckedChange={setNewMask} />
              {t("mask")}
            </label>
            <Button onClick={create} disabled={!newName.trim() || busy !== null} className="sm:ml-auto">
              {busy === "create" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              {t("create")}
            </Button>
          </CardContent>
        </Card>
      )}

      {rows === null ? (
        <div className="flex h-32 items-center justify-center">
          <Loader2 className="h-5 w-5 animate-spin text-primary" />
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border px-6 py-10 text-center text-sm text-muted-foreground">
          {t("empty")}
        </div>
      ) : (
        <div className="space-y-3">
          {rows.map((d) => (
            <Card key={d.id}>
              <CardContent className="space-y-4 pt-6">
                <div className="flex flex-wrap items-center gap-3">
                  <Users className="h-4 w-4 text-primary" />
                  <h3 className="text-sm font-semibold text-foreground">{d.name}</h3>
                  {d.mask_contacts && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
                      <EyeOff className="h-3 w-3" />
                      {t("maskedBadge")}
                    </span>
                  )}
                  <span className="text-xs text-muted-foreground">
                    {t("memberCount", { count: d.members.length })}
                  </span>
                  {canEditSettings && (
                    <div className="ml-auto flex items-center gap-3">
                      <label className="flex items-center gap-2 text-xs text-muted-foreground">
                        <Switch
                          checked={d.mask_contacts}
                          disabled={busy !== null}
                          onCheckedChange={(checked) =>
                            void run(
                              `mask-${d.id}`,
                              () => api(`/api/divisions/${d.id}`, "PATCH", { mask_contacts: checked }),
                              t("saved"),
                            )
                          }
                        />
                        {t("mask")}
                      </label>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={busy !== null}
                        aria-label={t("delete", { name: d.name })}
                        onClick={() => {
                          if (!window.confirm(t("deleteConfirm", { name: d.name }))) return;
                          void run(`delete-${d.id}`, () => api(`/api/divisions/${d.id}`, "DELETE"), t("deleted"));
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-red-500" />
                      </Button>
                    </div>
                  )}
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  {members.map((m) => {
                    const checked = d.members.includes(m.user_id);
                    if (!canEditSettings && !checked) return null;
                    return (
                      <label key={m.user_id} className="flex items-center gap-2 text-sm text-foreground">
                        <Checkbox
                          checked={checked}
                          disabled={!canEditSettings || busy !== null}
                          onCheckedChange={(value) => toggleMember(d, m.user_id, value === true)}
                        />
                        <span className="truncate">{m.full_name || t("unnamed")}</span>
                        <span className="text-xs text-muted-foreground">{m.account_role}</span>
                      </label>
                    );
                  })}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </section>
  );
}
