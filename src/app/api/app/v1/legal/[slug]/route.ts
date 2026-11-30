/**
 * GET /api/app/v1/legal/{impressum|datenschutz|agb|quellen}
 * → `{ slug, title, updatedAt, intro, sections: [{ id, heading, markdown }] }`
 *
 * Der Text kommt von der Seite der Website (eine Quelle, siehe
 * `src/lib/app-api/legal.ts`). Die Route holt das fertige HTML vom eigenen
 * Server, nicht über die öffentliche Adresse (Cloudflare), und hält das
 * Ergebnis eine Stunde im Speicher; scheitert das Holen, gilt der letzte
 * Stand weiter.
 */
import { NextResponse } from 'next/server';
import { resilient, type ResilientResult } from '@/lib/app-api/resilient';
import { LEGAL_SLUGS, legalFromHtml, type AppLegal, type LegalSlug } from '@/lib/app-api/legal';
import { SITE_ORIGIN } from '@/lib/site';

const TTL_MS = 60 * 60 * 1000;

/** Eigener Server; im Container und lokal Port 3000. */
function sourceOrigin(): string {
  return process.env.APP_LEGAL_SOURCE_ORIGIN ?? `http://127.0.0.1:${process.env.PORT ?? 3000}`;
}

async function loadLegal(slug: LegalSlug): Promise<AppLegal> {
  const res = await fetch(`${sourceOrigin()}/${slug}`, {
    headers: { accept: 'text/html', 'x-lt-internal': 'app-legal' },
    cache: 'no-store',
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`/${slug}: HTTP ${res.status}`);
  return legalFromHtml(await res.text(), slug, SITE_ORIGIN);
}

const loaders = new Map<LegalSlug, { at: number; get: () => Promise<ResilientResult<AppLegal>>; last: AppLegal | null }>();

async function getLegal(slug: LegalSlug): Promise<ResilientResult<AppLegal>> {
  let entry = loaders.get(slug);
  if (!entry) {
    entry = { at: 0, get: resilient(() => loadLegal(slug)), last: null };
    loaders.set(slug, entry);
  }
  if (entry.last && Date.now() - entry.at < TTL_MS) return { value: entry.last, stale: false };
  const result = await entry.get();
  if (!result.stale) {
    entry.last = result.value;
    entry.at = Date.now();
  }
  return result;
}

export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!(LEGAL_SLUGS as readonly string[]).includes(slug)) {
    return NextResponse.json({ error: `Unbekannt. Erlaubt: ${LEGAL_SLUGS.join(', ')}` }, { status: 404 });
  }
  try {
    const { value, stale } = await getLegal(slug as LegalSlug);
    return NextResponse.json(value, {
      headers: { 'Cache-Control': stale ? 'no-store' : 'public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400' },
    });
  } catch (err) {
    console.error('[app-api] legal:', slug, err instanceof Error ? err.message : err);
    return NextResponse.json(
      { error: 'Der Text ist gerade nicht verfügbar.' },
      { status: 503, headers: { 'Retry-After': '60', 'Cache-Control': 'no-store' } },
    );
  }
}
