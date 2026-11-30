/**
 * Rechtstexte für die App (`GET /api/app/v1/legal/{slug}`).
 *
 * Quelle bleiben die Seiten der Website (`src/app/[locale]/{impressum,
 * datenschutz,agb,quellen}/page.tsx`): die Route holt ihr fertiges HTML
 * und diese Datei zerlegt es in Abschnitte mit einfachem Markdown
 * (Absätze, Zwischentitel, Listen, Links, Fett). So steht der Text an einer
 * Stelle, und eine Änderung gilt ohne App-Update überall.
 *
 * Pur: nur HTML hinein, Daten heraus.
 */
import * as cheerio from 'cheerio';
import type { AnyNode, Element } from 'domhandler';

export const LEGAL_SLUGS = ['impressum', 'datenschutz', 'agb', 'quellen'] as const;
export type LegalSlug = (typeof LEGAL_SLUGS)[number];

export interface LegalSection {
  id: string;
  heading: string;
  markdown: string;
}

export interface AppLegal {
  slug: LegalSlug;
  title: string;
  /** ISO-Tag (YYYY-MM-DD) oder Monat (YYYY-MM) der letzten Änderung; null ohne Angabe. */
  updatedAt: string | null;
  /** Text vor dem ersten Abschnitt (Markdown), null wenn keiner. */
  intro: string | null;
  sections: LegalSection[];
}

const MONTHS: Record<string, string> = {
  januar: '01', jänner: '01', februar: '02', märz: '03', april: '04', mai: '05', juni: '06',
  juli: '07', august: '08', september: '09', oktober: '10', november: '11', dezember: '12',
};

/** „30. März 2026" → 2026-03-30, „November 2026" → 2026-11. */
export function parseGermanDate(text: string): string | null {
  const m = /(?:(\d{1,2})\.\s*)?([A-Za-zÄÖÜäöü]+)\s+(\d{4})/.exec(text);
  const month = m ? MONTHS[m[2].toLowerCase()] : undefined;
  if (!m || !month) return null;
  return m[1] ? `${m[3]}-${month}-${m[1].padStart(2, '0')}` : `${m[3]}-${month}`;
}

export function sectionId(heading: string): string {
  return heading
    .toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

const BLOCK = new Set(['p', 'div', 'section', 'ul', 'ol', 'li', 'h2', 'h3', 'h4', 'table']);

function isElement(n: AnyNode): n is Element {
  return n.type === 'tag';
}

const squash = (s: string) => s.replace(/[ \t\r\n\f]+/g, ' ');

function textOf(n: AnyNode): string {
  if (n.type === 'text') return (n as unknown as { data: string }).data;
  return isElement(n) ? n.children.map(textOf).join('') : '';
}

function absolute(href: string, origin: string): string {
  if (href.startsWith('/')) return `${origin}${href}`;
  return href;
}

/** Inhalt eines Elements als Markdown in einer Zeile (Zeilenumbrüche nur über <br>). */
function inline(nodes: AnyNode[], origin: string): string {
  let out = '';
  let prevElement = false;
  for (const n of nodes) {
    if (n.type === 'text') {
      out += squash((n as unknown as { data: string }).data);
      prevElement = false;
      continue;
    }
    if (!isElement(n)) continue;
    const tag = n.name;
    if (tag === 'svg' || tag === 'script' || tag === 'style') continue;
    if (tag === 'br') {
      out += '  \n';
      prevElement = false;
      continue;
    }
    // Deko ohne Buchstaben oder Ziffern (Symbole, Emoji, Pfeile) fällt weg.
    if (tag === 'span' && !/[\p{L}\p{N}]/u.test(textOf(n))) continue;
    // Zwei Elemente ohne Leerraum dazwischen (Link neben Abzeichen): trennen.
    if (prevElement && out && !/\s$/.test(out)) out += ' · ';
    prevElement = true;
    const inner = inline(n.children, origin);
    if (tag === 'a') {
      const href = n.attribs.href;
      const text = inner.trim();
      out += href && text ? `[${text}](${absolute(href, origin)})` : inner;
    } else if (tag === 'strong' || tag === 'b') {
      out += inner.trim() ? `**${inner.trim()}**` : '';
    } else if (tag === 'em' || tag === 'i') {
      out += inner.trim() ? `*${inner.trim()}*` : '';
    } else if (tag === 'code') {
      out += `\`${inner.trim()}\``;
    } else {
      out += inner;
    }
  }
  return out;
}

const tidy = (s: string) => s.replace(/ *\n */g, '\n').replace(/ {2,}/g, ' ').trim().replace(/  \n/g, '  \n');

/** Block-Inhalt als Markdown-Absätze. */
function blocks(nodes: AnyNode[], origin: string, skip?: (el: Element) => boolean): string[] {
  const out: string[] = [];
  let pending: AnyNode[] = [];
  const flush = () => {
    const text = tidy(inline(pending, origin).replace(/ {2}\n/g, '\u0000')).replace(/\u0000/g, '  \n');
    if (text) out.push(text);
    pending = [];
  };
  for (const n of nodes) {
    if (!isElement(n) || !BLOCK.has(n.name)) {
      pending.push(n);
      continue;
    }
    flush();
    if (skip?.(n)) continue;
    switch (n.name) {
      case 'h2':
      case 'h3':
      case 'h4': {
        const text = tidy(inline(n.children, origin));
        if (text) out.push(`### ${text}`);
        break;
      }
      case 'ul':
      case 'ol': {
        const items = n.children.filter(isElement).filter(c => c.name === 'li');
        const lines = items
          .map((li, i) => {
            const text = blocks(li.children, origin).join(' ');
            return text ? `${n.name === 'ol' ? `${i + 1}.` : '-'} ${text}` : '';
          })
          .filter(Boolean);
        if (lines.length) out.push(lines.join('\n'));
        break;
      }
      default:
        out.push(...blocks(n.children, origin, skip));
    }
  }
  flush();
  return out;
}

/**
 * Seite der Website → Rechtstext der App. Erwartet das vollständige HTML
 * einer der vier Seiten; der Inhalt ist der Container um die <h1>.
 */
export function legalFromHtml(html: string, slug: LegalSlug, origin: string): AppLegal {
  const $ = cheerio.load(html);
  const h1 = $('h1').first();
  if (h1.length === 0) throw new Error(`legal/${slug}: keine Überschrift gefunden`);
  const title = tidy(h1.text());
  const container = h1.parent();

  let updatedAt: string | null = null;
  const intro: AnyNode[] = [];
  const sections: LegalSection[] = [];
  let seenSection = false;

  const visit = (nodes: AnyNode[]) => {
    for (const n of nodes) {
      if (!isElement(n)) {
        if (!seenSection) intro.push(n);
        continue;
      }
      if (n === h1.get(0)) continue;
      const text = $(n).text();
      if (/Zuletzt aktualisiert:/.test(text) && $(n).find('section').length === 0) {
        updatedAt = parseGermanDate(text.replace(/[\s\S]*Zuletzt aktualisiert:/, ''));
        continue;
      }
      if (n.name === 'section') {
        seenSection = true;
        const h2 = n.children.filter(isElement).find(c => c.name === 'h2');
        const heading = h2 ? tidy(inline(h2.children, origin)) : '';
        const markdown = blocks(n.children, origin, el => el === h2).join('\n\n');
        sections.push({ id: sectionId(heading) || `abschnitt-${sections.length + 1}`, heading, markdown });
        continue;
      }
      if ($(n).find('section').length > 0) {
        visit(n.children);
        continue;
      }
      if (!seenSection) intro.push(n);
    }
  };
  visit(container.contents().toArray());

  const introMd = blocks(intro.filter(n => !(isElement(n) && n.name === 'a' && /Zurück/.test($(n).text()))), origin).join('\n\n');
  return { slug, title, updatedAt, intro: introMd || null, sections };
}
