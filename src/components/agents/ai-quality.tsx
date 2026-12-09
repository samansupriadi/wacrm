'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { format } from 'date-fns';
import { CheckCircle2, Loader2, Play, Plus, RotateCcw, Trash2, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import { useCan } from '@/hooks/use-can';
import { getDateLocale } from '@/i18n/date-locale';
import { cn } from '@/lib/utils';
import { TEST_CASES_MAX } from '@/lib/ai/test-cases';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';

interface Unanswered {
  id: string;
  conversation_id: string | null;
  question: string;
  reason: 'no_answer' | 'limit';
  created_at: string;
  resolved_at: string | null;
}

interface TestCase {
  id: string;
  question: string;
  expected_keywords: string[];
  expect_handoff: boolean;
  last_run_at: string | null;
  last_passed: boolean | null;
  last_reply: string | null;
  last_handoff: boolean | null;
  last_error: string | null;
}

async function call(path: string, method: string, body?: unknown) {
  const res = await fetch(path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: res.ok, json };
}

/** Agents → Quality: unanswered questions and saved test cases (migration 076). */
export function AiQuality() {
  return (
    <div className="space-y-6">
      <UnansweredCard />
      <TestCasesCard />
    </div>
  );
}

function UnansweredCard() {
  const t = useTranslations('Agents.quality.unanswered');
  const dateLocale = getDateLocale(useLocale());
  const canResolve = useCan('send-messages');
  const [showResolved, setShowResolved] = useState(false);
  const [rows, setRows] = useState<Unanswered[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let query = createClient()
      .from('ai_unanswered_questions')
      .select('id, conversation_id, question, reason, created_at, resolved_at')
      .order('created_at', { ascending: false })
      .limit(100);
    query = showResolved ? query.not('resolved_at', 'is', null) : query.is('resolved_at', null);
    query.then(({ data, error }) => {
      if (cancelled) return;
      if (error) toast.error(t('loadFailed'));
      setRows((data as Unanswered[]) ?? []);
    });
    return () => {
      cancelled = true;
    };
  }, [showResolved, version, t]);

  async function toggle(row: Unanswered) {
    setBusy(row.id);
    const { ok } = await call(`/api/ai/unanswered/${row.id}`, 'PATCH', { resolved: !row.resolved_at });
    setBusy(null);
    if (!ok) {
      toast.error(t('updateFailed'));
      return;
    }
    setVersion((v) => v + 1);
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="text-foreground">{t('title')}</CardTitle>
            <CardDescription>{t('description')}</CardDescription>
          </div>
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <Switch
              checked={showResolved}
              onCheckedChange={(v) => {
                setRows(null);
                setShowResolved(v);
              }}
            />
            {t('showResolved')}
          </label>
        </div>
      </CardHeader>
      <CardContent>
        {rows === null ? (
          <div className="flex h-24 items-center justify-center">
            <Loader2 className="h-5 w-5 animate-spin text-primary" />
          </div>
        ) : rows.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            {showResolved ? t('emptyResolved') : t('empty')}
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {rows.map((row) => (
              <li key={row.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start">
                <div className="min-w-0 flex-1">
                  <p className="whitespace-pre-wrap break-words text-sm text-foreground">{row.question}</p>
                  <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span
                      className={cn(
                        'rounded-full px-2 py-0.5 font-medium',
                        row.reason === 'limit'
                          ? 'bg-amber-500/10 text-amber-700 dark:text-amber-400'
                          : 'bg-red-500/10 text-red-700 dark:text-red-400',
                      )}
                    >
                      {t(`reason.${row.reason}`)}
                    </span>
                    {format(new Date(row.created_at), 'd MMM yyyy, HH:mm', { locale: dateLocale })}
                    {row.conversation_id && (
                      <Link href={`/inbox?c=${row.conversation_id}`} className="text-primary hover:underline">
                        {t('openConversation')}
                      </Link>
                    )}
                  </p>
                </div>
                {canResolve && (
                  <Button variant="outline" size="sm" disabled={busy !== null} onClick={() => void toggle(row)}>
                    {busy === row.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : row.resolved_at ? (
                      <RotateCcw className="h-3.5 w-3.5" />
                    ) : (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    )}
                    {row.resolved_at ? t('reopen') : t('resolve')}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-xs text-muted-foreground">{t('hint')}</p>
      </CardContent>
    </Card>
  );
}

function TestCasesCard() {
  const t = useTranslations('Agents.quality.tests');
  const { canEditSettings } = useAuth();
  const [cases, setCases] = useState<TestCase[] | null>(null);
  const [question, setQuestion] = useState('');
  const [keywords, setKeywords] = useState('');
  const [expectHandoff, setExpectHandoff] = useState(false);
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState<Set<string>>(new Set());
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let cancelled = false;
    createClient()
      .from('ai_test_cases')
      .select('id, question, expected_keywords, expect_handoff, last_run_at, last_passed, last_reply, last_handoff, last_error')
      .order('created_at')
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) toast.error(t('loadFailed'));
        setCases((data as TestCase[]) ?? []);
      });
    return () => {
      cancelled = true;
    };
  }, [version, t]);

  const replaceCase = useCallback((next: TestCase) => {
    setCases((prev) => (prev ? prev.map((c) => (c.id === next.id ? next : c)) : prev));
  }, []);

  async function add() {
    setSaving(true);
    const { ok, json } = await call('/api/ai/test-cases', 'POST', {
      question,
      expected_keywords: keywords,
      expect_handoff: expectHandoff,
    });
    setSaving(false);
    if (!ok) {
      toast.error(typeof json.error === 'string' ? json.error : t('saveFailed'));
      return;
    }
    setQuestion('');
    setKeywords('');
    setExpectHandoff(false);
    setVersion((v) => v + 1);
  }

  async function runOne(id: string): Promise<boolean> {
    setRunning((prev) => new Set(prev).add(id));
    const { ok, json } = await call(`/api/ai/test-cases/${id}/run`, 'POST');
    setRunning((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
    if (json.test_case) replaceCase(json.test_case as TestCase);
    if (!ok && !json.test_case) {
      toast.error(typeof json.error === 'string' ? json.error : t('runFailed'));
      return false;
    }
    return true;
  }

  async function runAll() {
    // Sequential: keeps within the provider's rate limit and shows progress.
    for (const c of cases ?? []) {
      if (!(await runOne(c.id))) break;
    }
  }

  async function remove(id: string) {
    if (!window.confirm(t('deleteConfirm'))) return;
    const { ok } = await call(`/api/ai/test-cases/${id}`, 'DELETE');
    if (!ok) {
      toast.error(t('saveFailed'));
      return;
    }
    setVersion((v) => v + 1);
  }

  const passed = (cases ?? []).filter((c) => c.last_passed === true).length;
  const ran = (cases ?? []).filter((c) => c.last_run_at).length;

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="text-foreground">{t('title')}</CardTitle>
            <CardDescription>{t('description')}</CardDescription>
          </div>
          {canEditSettings && (cases?.length ?? 0) > 0 && (
            <Button size="sm" onClick={() => void runAll()} disabled={running.size > 0}>
              {running.size > 0 ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
              {t('runAll')}
            </Button>
          )}
        </div>
        {ran > 0 && (
          <p className="text-xs text-muted-foreground">{t('summary', { passed, total: ran })}</p>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        {canEditSettings && (
          <div className="space-y-3 rounded-lg border border-border p-3">
            <div className="grid gap-1.5">
              <Label htmlFor="tc-question">{t('question')}</Label>
              <Textarea
                id="tc-question"
                rows={2}
                maxLength={2000}
                value={question}
                placeholder={t('questionPlaceholder')}
                onChange={(e) => setQuestion(e.target.value)}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="tc-keywords">{t('keywords')}</Label>
              <Input
                id="tc-keywords"
                value={keywords}
                placeholder={t('keywordsPlaceholder')}
                onChange={(e) => setKeywords(e.target.value)}
                disabled={expectHandoff}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-sm text-muted-foreground">
                <Switch checked={expectHandoff} onCheckedChange={setExpectHandoff} />
                {t('expectHandoff')}
              </label>
              <Button
                size="sm"
                onClick={() => void add()}
                disabled={saving || !question.trim() || (cases?.length ?? 0) >= TEST_CASES_MAX}
              >
                {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                {t('add')}
              </Button>
            </div>
          </div>
        )}

        {cases === null ? (
          <div className="flex h-24 items-center justify-center">
            <Loader2 className="h-5 w-5 animate-spin text-primary" />
          </div>
        ) : cases.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">{t('empty')}</p>
        ) : (
          <ul className="divide-y divide-border">
            {cases.map((c) => (
              <li key={c.id} className="space-y-2 py-3">
                <div className="flex items-start gap-2">
                  {c.last_run_at === null ? (
                    <span className="mt-0.5 h-4 w-4 shrink-0 rounded-full border border-border" aria-label={t('notRun')} />
                  ) : c.last_passed ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" aria-label={t('passed')} />
                  ) : (
                    <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-500" aria-label={t('failed')} />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-sm font-medium text-foreground">{c.question}</p>
                    <p className="text-xs text-muted-foreground">
                      {c.expect_handoff
                        ? t('expectsHandoff')
                        : c.expected_keywords.length > 0
                          ? t('expectsKeywords', { keywords: c.expected_keywords.join(', ') })
                          : t('expectsAnswer')}
                    </p>
                  </div>
                  {canEditSettings && (
                    <div className="flex shrink-0 gap-1">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => void runOne(c.id)}
                        disabled={running.has(c.id)}
                        aria-label={t('run')}
                      >
                        {running.has(c.id) ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => void remove(c.id)} aria-label={t('delete')}>
                        <Trash2 className="h-3.5 w-3.5 text-red-500" />
                      </Button>
                    </div>
                  )}
                </div>
                {c.last_error ? (
                  <p className="ml-6 text-xs text-red-600 dark:text-red-400">{c.last_error}</p>
                ) : c.last_run_at ? (
                  <p className="ml-6 whitespace-pre-wrap break-words rounded-md bg-muted/50 px-2 py-1.5 text-xs text-muted-foreground">
                    {c.last_handoff ? t('handedOff') : c.last_reply}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-muted-foreground">{t('hint', { max: TEST_CASES_MAX })}</p>
      </CardContent>
    </Card>
  );
}
