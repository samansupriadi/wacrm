// GET /l/:slug/go/:id — count a click on a link-in-bio button, then
// redirect to its target. Only targets stored on the published page are
// reachable, so this is not an open redirect.

import { NextResponse } from 'next/server';

import { supabaseAdmin } from '@/lib/flows/admin-client';
import { checkRateLimit, getClientIp, RATE_LIMITS } from '@/lib/rate-limit';
import {
  isSafeUrl,
  SLUG_RE,
  whatsappHref,
  type BioLink,
} from '@/lib/social/bio';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ slug: string; id: string }> }
) {
  const { slug, id } = await params;
  const home = new URL(`/l/${encodeURIComponent(slug)}`, request.url);
  if (!SLUG_RE.test(slug)) return NextResponse.redirect(home, 302);

  const db = supabaseAdmin();
  const { data } = await db
    .from('bio_pages')
    .select('links, whatsapp_number, whatsapp_text')
    .eq('slug', slug)
    .eq('published', true)
    .maybeSingle();
  if (!data) return NextResponse.redirect(home, 302);

  let target: string | null = null;
  if (id === 'whatsapp' && data.whatsapp_number) {
    target = whatsappHref(
      data.whatsapp_number as string,
      (data.whatsapp_text as string) ?? ''
    );
  } else {
    const link = ((data.links ?? []) as BioLink[]).find((l) => l.id === id);
    if (link && isSafeUrl(link.url)) target = link.url;
  }
  if (!target) return NextResponse.redirect(home, 302);

  const ip = getClientIp(request);
  if (checkRateLimit(`bio-click:${ip}:${slug}`, RATE_LIMITS.bioHit).success) {
    await db.rpc('bio_page_hit', { p_slug: slug, p_target: id }).then(
      () => undefined,
      () => undefined
    );
  }
  return NextResponse.redirect(target, 302);
}
