// ============================================================
// Transactional email via Resend's HTTP API (no SDK dependency).
//
// Env
//   RESEND_API_KEY — https://resend.com/api-keys
//   EMAIL_FROM     — verified sender, e.g. "KontakKu <billing@kontakku.id>"
//
// When either is missing, `sendEmail` logs and returns
// { sent: false, reason: 'not_configured' } — callers treat email as
// best-effort and never fail a request because of it.
// ============================================================

export interface EmailMessage {
  to: string[];
  subject: string;
  html: string;
  text: string;
}

export type SendResult =
  | { sent: true; id: string | null }
  | {
      sent: false;
      reason: 'not_configured' | 'no_recipients' | 'provider_error';
      detail?: string;
    };

export function emailConfigured(): boolean {
  return Boolean(
    process.env.RESEND_API_KEY?.trim() && process.env.EMAIL_FROM?.trim()
  );
}

export async function sendEmail(
  msg: EmailMessage,
  fetchImpl: typeof fetch = fetch
): Promise<SendResult> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.EMAIL_FROM?.trim();
  if (!apiKey || !from) {
    console.info('[email] not configured; skipped:', msg.subject);
    return { sent: false, reason: 'not_configured' };
  }
  const to = [...new Set(msg.to.map((e) => e.trim()).filter(Boolean))];
  if (to.length === 0) return { sent: false, reason: 'no_recipients' };

  try {
    const res = await fetchImpl('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to,
        subject: msg.subject,
        html: msg.html,
        text: msg.text,
      }),
    });
    const body = (await res.json().catch(() => null)) as {
      id?: string;
      message?: string;
    } | null;
    if (!res.ok) {
      return {
        sent: false,
        reason: 'provider_error',
        detail: body?.message ?? `HTTP ${res.status}`,
      };
    }
    return { sent: true, id: body?.id ?? null };
  } catch (err) {
    return {
      sent: false,
      reason: 'provider_error',
      detail: err instanceof Error ? err.message : String(err),
    };
  }
}

/** Escape text for interpolation into the HTML body. */
export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Minimal, client-safe layout: one heading, paragraphs, one button.
 * Inline styles only (email clients strip <style>).
 */
export function renderEmailLayout(opts: {
  brand: string;
  heading: string;
  paragraphs: string[];
  button?: { label: string; url: string };
  footer: string;
}): { html: string; text: string } {
  const p = opts.paragraphs
    .map(
      (t) =>
        `<p style="margin:0 0 14px;font-size:15px;line-height:1.55;color:#334155">${escapeHtml(t)}</p>`
    )
    .join('');
  const btn = opts.button
    ? `<p style="margin:22px 0"><a href="${escapeHtml(opts.button.url)}" style="display:inline-block;background:#7c3aed;color:#ffffff;text-decoration:none;padding:11px 20px;border-radius:8px;font-weight:600;font-size:15px">${escapeHtml(opts.button.label)}</a></p>`
    : '';
  const html = `<!doctype html><html><body style="margin:0;background:#f1f5f9;padding:24px;font-family:Arial,Helvetica,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;padding:28px">
<tr><td>
<p style="margin:0 0 18px;font-size:16px;font-weight:700;color:#7c3aed">${escapeHtml(opts.brand)}</p>
<h1 style="margin:0 0 16px;font-size:20px;color:#0f172a">${escapeHtml(opts.heading)}</h1>
${p}${btn}
<p style="margin:24px 0 0;font-size:12px;color:#94a3b8">${escapeHtml(opts.footer)}</p>
</td></tr></table></td></tr></table></body></html>`;
  const text = [
    opts.heading,
    '',
    ...opts.paragraphs,
    ...(opts.button ? ['', `${opts.button.label}: ${opts.button.url}`] : []),
    '',
    '—',
    opts.footer,
  ].join('\n');
  return { html, text };
}
