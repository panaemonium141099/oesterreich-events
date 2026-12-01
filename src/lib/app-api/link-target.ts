/**
 * Website-Pfad → Ziel in der App (Übergabe 5.3). Die Blog-Beiträge führen
 * ihren Knopf am Ende als Pfad der Website (`ctaLink`: `/entdecken`,
 * `/map?bundesland=…&category=…`, `/steiermark`, `/thema/kultur`,
 * `/festivals/<slug>`); die App braucht stattdessen etwas, das sie selbst
 * öffnen kann. Was hier keine Entsprechung hat, bleibt ein Link auf die
 * Website (`kind: 'web'`). Pur, ohne I/O.
 */
import { bundeslandToId } from '@/lib/bundeslaender';
import { resolveCategoryParam } from '@/lib/category-classifier/taxonomy';
import { getGemeindeBySlug } from '@/lib/gemeinden/data';
import { getThemeBySlug } from '@/lib/themes/data';
import { isoDayParam } from '@/lib/landing/day-labels';

export type AppLinkTarget =
  /** Liste: `GET /api/app/v1/events?<query>`; `view` sagt, ob die Website sie als Karte zeigte. */
  | { kind: 'events'; query: Record<string, string>; view: 'list' | 'map' }
  /** Festival: `GET /api/app/v1/festivals/<id>`. */
  | { kind: 'festival'; id: string }
  /** Keine Entsprechung in der App: die Seite im Browser. */
  | { kind: 'web'; url: string };

const LOCALE_PREFIX = /^\/(?:de|en)(?=\/|$)/;

/** Ziel zu einem Pfad der Website (mit oder ohne Abfrage). */
export function appTargetForPath(path: string, origin: string): AppLinkTarget {
  const web: AppLinkTarget = { kind: 'web', url: new URL(path, origin).toString() };
  let url: URL;
  try {
    url = new URL(path, origin);
  } catch {
    return web;
  }
  if (url.origin !== new URL(origin).origin) return { kind: 'web', url: url.toString() };
  const pathname = decodeURIComponent(url.pathname).replace(LOCALE_PREFIX, '').replace(/\/+$/, '') || '/';
  const q = url.searchParams;
  const segments = pathname.split('/').filter(Boolean);

  if (pathname === '/entdecken') {
    if (q.get('mode') === 'smart') return web;
    return { kind: 'events', query: entdeckenQuery(q), view: 'list' };
  }
  if (pathname === '/map') return { kind: 'events', query: mapQuery(q), view: 'map' };

  if (segments.length === 1) {
    const bl = bundeslandToId(segments[0]);
    if (bl && bl === segments[0]) return { kind: 'events', query: { bundesland: bl }, view: 'list' };
  }
  if (segments.length === 2 && segments[0] === 'thema') {
    const theme = getThemeBySlug(segments[1]);
    if (theme) return { kind: 'events', query: { category: theme.category }, view: 'list' };
  }
  if (segments.length === 2 && segments[0] === 'gemeinde') {
    const g = getGemeindeBySlug(segments[1]);
    if (g) return { kind: 'events', query: { placeId: `g:${g.gkz}` }, view: 'list' };
  }
  if (segments.length === 2 && segments[0] === 'festivals') {
    return { kind: 'festival', id: segments[1] };
  }
  return web;
}

/** /entdecken-Parameter der Website → Parameter von `GET /events`. */
function entdeckenQuery(q: URLSearchParams): Record<string, string> {
  const out: Record<string, string> = {};
  const search = q.get('search') ?? q.get('region');
  if (search) out.search = search;
  const category = q.get('category');
  if (category) out.category = resolveCategoryParam(category) ?? category;
  const district = q.get('district');
  if (district) out.district = district;
  const bl = (q.get('bl') ?? '').split(',').map(b => bundeslandToId(b)).filter((b): b is NonNullable<typeof b> => Boolean(b));
  if (bl.length === 1) out.bundesland = bl[0];
  else if (bl.length > 1) out.bundeslands = bl.join(',');
  if (q.get('ort')) out.placeName = q.get('ort')!;
  if (q.get('plz')) out.placePostalCode = q.get('plz')!;
  const thema = q.get('thema');
  const saison = q.get('saison');
  if (thema) out.thema = thema;
  else if (saison) out.saison = saison;
  const von = isoDayParam(q.get('von'));
  if (von) out.dateFrom = von;
  const bis = isoDayParam(q.get('bis'));
  if (bis) out.dateTo = bis;
  return out;
}

/** /map-Parameter der Blog-Knöpfe (`bundesland` bzw. `region`, `category`). */
function mapQuery(q: URLSearchParams): Record<string, string> {
  const out: Record<string, string> = {};
  const bl = bundeslandToId(q.get('bundesland') ?? q.get('region'));
  if (bl) out.bundesland = bl;
  const category = q.get('category');
  if (category) out.category = resolveCategoryParam(category) ?? category;
  return out;
}
