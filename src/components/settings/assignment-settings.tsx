"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Loader2, UserRoundCog } from "lucide-react";
import { useTranslations } from "next-intl";

import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { parseOptionalInt } from "@/lib/inbox/auto-assign";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

interface Saved {
  autoAssign: boolean;
  cap: number | null;
  idle: number | null;
}

const asText = (n: number | null) => (n === null ? "" : String(n));

/** Auto-assign, workload cap and idle reassignment (migration 079). */
export function AssignmentSettings() {
  const { accountId, canEditSettings, profileLoading } = useAuth();
  const t = useTranslations("Settings.inbox.assignment");
  const [saved, setSaved] = useState<Saved | null>(null);
  const [autoAssign, setAutoAssign] = useState(false);
  const [capText, setCapText] = useState("");
  const [idleOn, setIdleOn] = useState(false);
  const [idleText, setIdleText] = useState("15");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!accountId) return;
    let cancelled = false;
    createClient()
      .from("accounts")
      .select("auto_assign_enabled, max_open_per_agent, idle_reassign_minutes")
      .eq("id", accountId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error || !data) {
          toast.error(t("loadFailed"));
          return;
        }
        const next: Saved = {
          autoAssign: data.auto_assign_enabled,
          cap: data.max_open_per_agent,
          idle: data.idle_reassign_minutes,
        };
        setSaved(next);
        setAutoAssign(next.autoAssign);
        setCapText(asText(next.cap));
        setIdleOn(next.idle !== null);
        setIdleText(next.idle === null ? "15" : String(next.idle));
      });
    return () => {
      cancelled = true;
    };
  }, [accountId, t]);

  const cap = parseOptionalInt(capText, 1, 1000);
  const idleParsed = parseOptionalInt(idleText, 5, 1440);
  const idle = idleOn ? idleParsed : null;
  const valid = cap !== undefined && (!idleOn || (idleParsed !== undefined && idleParsed !== null));
  const dirty =
    saved !== null &&
    (autoAssign !== saved.autoAssign || cap !== saved.cap || idle !== saved.idle);
  const disabled = !canEditSettings || profileLoading || saved === null;

  async function handleSave() {
    if (!accountId || !valid || !dirty || cap === undefined || idle === undefined) return;
    setSaving(true);
    const { error } = await createClient()
      .from("accounts")
      .update({
        auto_assign_enabled: autoAssign,
        max_open_per_agent: cap,
        idle_reassign_minutes: idle,
      })
      .eq("id", accountId);
    setSaving(false);
    if (error) {
      toast.error(t("saveFailed"));
      return;
    }
    setSaved({ autoAssign, cap, idle });
    toast.success(t("saveSuccess"));
  }

  return (
    <Card className="mt-6">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-foreground">
          <UserRoundCog className="size-4 text-primary" />
          {t("title")}
        </CardTitle>
        <CardDescription className="text-muted-foreground">{t("description")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <Label htmlFor="auto-assign" className="text-foreground">
              {t("autoAssign")}
            </Label>
            <p className="text-xs text-muted-foreground">{t("autoAssignHint")}</p>
          </div>
          <Switch id="auto-assign" checked={autoAssign} onCheckedChange={setAutoAssign} disabled={disabled} />
        </div>

        <div className="grid gap-2 sm:max-w-xs">
          <Label htmlFor="max-open" className="text-muted-foreground">
            {t("cap")}
          </Label>
          <Input
            id="max-open"
            type="number"
            inputMode="numeric"
            min={1}
            max={1000}
            placeholder={t("capPlaceholder")}
            value={capText}
            onChange={(e) => setCapText(e.target.value)}
            disabled={disabled}
            aria-invalid={cap === undefined}
          />
          <p className="text-xs text-muted-foreground">{cap === undefined ? t("capInvalid") : t("capHint")}</p>
        </div>

        <div className="flex items-start justify-between gap-4 border-t border-border pt-5">
          <div>
            <Label htmlFor="idle-reassign" className="text-foreground">
              {t("idleReassign")}
            </Label>
            <p className="text-xs text-muted-foreground">{t("idleReassignHint")}</p>
          </div>
          <Switch id="idle-reassign" checked={idleOn} onCheckedChange={setIdleOn} disabled={disabled} />
        </div>
        <div className="grid gap-2 sm:max-w-xs">
          <Label htmlFor="idle-reassign-minutes" className="text-muted-foreground">
            {t("idleMinutes")}
          </Label>
          <Input
            id="idle-reassign-minutes"
            type="number"
            inputMode="numeric"
            min={5}
            max={1440}
            value={idleText}
            onChange={(e) => setIdleText(e.target.value)}
            disabled={disabled || !idleOn}
            aria-invalid={idleOn && (idleParsed === undefined || idleParsed === null)}
          />
          <p className="text-xs text-muted-foreground">
            {idleOn && (idleParsed === undefined || idleParsed === null) ? t("idleInvalid") : t("idleHint")}
          </p>
        </div>

        <p className="rounded-md bg-muted/50 px-3 py-2 text-xs text-muted-foreground">{t("rules")}</p>

        {canEditSettings ? (
          <Button onClick={handleSave} disabled={saving || !dirty || !valid}>
            {saving && <Loader2 className="size-4 animate-spin" />}
            {t("save")}
          </Button>
        ) : (
          <p className="text-xs text-muted-foreground">{t("adminOnly")}</p>
        )}
      </CardContent>
    </Card>
  );
}
