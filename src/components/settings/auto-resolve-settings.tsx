"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Loader2, MessageSquareHeart } from "lucide-react";
import { useTranslations } from "next-intl";

import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { parseIdleMinutes } from "@/lib/inbox/csat";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

interface Saved {
  autoResolve: boolean;
  idleMinutes: number;
  csat: boolean;
  question: string;
}

/** Idle auto-resolve + CSAT survey settings (migration 073). */
export function AutoResolveSettings() {
  const { accountId, canEditSettings, profileLoading } = useAuth();
  const t = useTranslations("Settings.inbox.autoResolve");
  const [saved, setSaved] = useState<Saved | null>(null);
  const [autoResolve, setAutoResolve] = useState(false);
  const [idle, setIdle] = useState("");
  const [csat, setCsat] = useState(false);
  const [question, setQuestion] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!accountId) return;
    let cancelled = false;
    createClient()
      .from("accounts")
      .select("auto_resolve_enabled, auto_resolve_idle_minutes, csat_enabled, csat_question")
      .eq("id", accountId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error || !data) {
          toast.error(t("loadFailed"));
          return;
        }
        const next: Saved = {
          autoResolve: data.auto_resolve_enabled,
          idleMinutes: data.auto_resolve_idle_minutes,
          csat: data.csat_enabled,
          question: data.csat_question ?? "",
        };
        setSaved(next);
        setAutoResolve(next.autoResolve);
        setIdle(String(next.idleMinutes));
        setCsat(next.csat);
        setQuestion(next.question);
      });
    return () => {
      cancelled = true;
    };
  }, [accountId, t]);

  const idleMinutes = parseIdleMinutes(idle);
  const questionOk = question.length <= 1024;
  const dirty =
    saved !== null &&
    (autoResolve !== saved.autoResolve ||
      idleMinutes !== saved.idleMinutes ||
      csat !== saved.csat ||
      question.trim() !== saved.question);
  const valid = idleMinutes !== null && questionOk;
  const disabled = !canEditSettings || profileLoading || saved === null;

  async function handleSave() {
    if (!accountId || !valid || !dirty || idleMinutes === null) return;
    setSaving(true);
    const trimmed = question.trim();
    const { error } = await createClient()
      .from("accounts")
      .update({
        auto_resolve_enabled: autoResolve,
        auto_resolve_idle_minutes: idleMinutes,
        csat_enabled: csat,
        csat_question: trimmed || null,
      })
      .eq("id", accountId);
    setSaving(false);
    if (error) {
      toast.error(t("saveFailed"));
      return;
    }
    setSaved({ autoResolve, idleMinutes, csat, question: trimmed });
    setQuestion(trimmed);
    toast.success(t("saveSuccess"));
  }

  return (
    <Card className="mt-6">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-foreground">
          <MessageSquareHeart className="size-4 text-primary" />
          {t("title")}
        </CardTitle>
        <CardDescription className="text-muted-foreground">{t("description")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <Label htmlFor="auto-resolve" className="text-foreground">
              {t("autoResolve")}
            </Label>
            <p className="text-xs text-muted-foreground">{t("autoResolveHint")}</p>
          </div>
          <Switch
            id="auto-resolve"
            checked={autoResolve}
            onCheckedChange={setAutoResolve}
            disabled={disabled}
          />
        </div>
        <div className="grid gap-2 sm:max-w-xs">
          <Label htmlFor="idle-minutes" className="text-muted-foreground">
            {t("idleMinutes")}
          </Label>
          <Input
            id="idle-minutes"
            type="number"
            inputMode="numeric"
            min={15}
            max={10080}
            value={idle}
            onChange={(e) => setIdle(e.target.value)}
            disabled={disabled || !autoResolve}
            aria-invalid={idle !== "" && idleMinutes === null}
          />
          <p className="text-xs text-muted-foreground">
            {idle !== "" && idleMinutes === null ? t("idleInvalid") : t("idleHint")}
          </p>
        </div>

        <div className="flex items-start justify-between gap-4 border-t border-border pt-5">
          <div>
            <Label htmlFor="csat-enabled" className="text-foreground">
              {t("csat")}
            </Label>
            <p className="text-xs text-muted-foreground">{t("csatHint")}</p>
          </div>
          <Switch id="csat-enabled" checked={csat} onCheckedChange={setCsat} disabled={disabled} />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="csat-question" className="text-muted-foreground">
            {t("question")}
          </Label>
          <Textarea
            id="csat-question"
            rows={3}
            maxLength={1024}
            value={question}
            placeholder={t("questionPlaceholder")}
            onChange={(e) => setQuestion(e.target.value)}
            disabled={disabled || !csat}
          />
        </div>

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
