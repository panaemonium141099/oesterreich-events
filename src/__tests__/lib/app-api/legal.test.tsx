import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import ImpressumPage from '@/app/[locale]/impressum/page';
import DatenschutzPage from '@/app/[locale]/datenschutz/page';
import AgbPage from '@/app/[locale]/agb/page';
import QuellenPage from '@/app/[locale]/quellen/page';
import { legalFromHtml, parseGermanDate, sectionId } from '@/lib/app-api/legal';

const ORIGIN = 'https://example.test';

describe('legalFromHtml an den echten Seiten', () => {
  it('Impressum: Titel, Datum, Abschnitte, Zeilenumbrüche und Links', () => {
    const legal = legalFromHtml(renderToStaticMarkup(<ImpressumPage />), 'impressum', ORIGIN);
    expect(legal.title).toBe('Impressum');
    expect(legal.updatedAt).toBe('2026-03-30');
    expect(legal.intro).toBeNull();
    expect(legal.sections.map(s => s.heading)).toEqual([
      'Angaben gemäß § 5 E-Commerce-Gesetz (ECG)',
      'Kontakt',
      'Verantwortlich für den Inhalt',
      'Haftungsausschluss',
      'Datenquellen & Lizenzen',
      'Streitbeilegung',
    ]);
    expect(legal.sections[0].markdown).toBe('Jonathan Glatz  \nKreuzgasse 7  \n7061 Trausdorf an der Wulka  \nÖsterreich');
    expect(legal.sections[1].markdown).toContain('(mailto:office@');
    expect(legal.sections[3].markdown).toContain('### Haftung für Inhalte');
    expect(legal.sections[4].markdown).toContain(`(${ORIGIN}/quellen)`);
    expect(JSON.stringify(legal)).not.toContain('Zurück zur Startseite');
  });

  it('Datenschutz und AGB: Listen werden zu Markdown-Listen, nichts geht verloren', () => {
    for (const [Page, slug] of [[DatenschutzPage, 'datenschutz'], [AgbPage, 'agb']] as const) {
      const html = renderToStaticMarkup(<Page />);
      const legal = legalFromHtml(html, slug, ORIGIN);
      expect(legal.sections.length).toBeGreaterThanOrEqual(10);
      expect(legal.updatedAt).toMatch(/^2026-\d\d-\d\d$/);
      expect(legal.sections.some(s => /^- /m.test(s.markdown))).toBe(true);
      // Jeder Abschnitt der Seite kommt an, keiner ist leer.
      expect(legal.sections.length).toBe((html.match(/<section/g) ?? []).length);
      expect(legal.sections.every(s => s.heading && s.markdown)).toBe(true);
    }
  });

  it('Quellen: Einleitung und je Kategorie ein Abschnitt', () => {
    const legal = legalFromHtml(renderToStaticMarkup(<QuellenPage />), 'quellen', ORIGIN);
    expect(legal.title).toBe('Datenquellen & Lizenzen');
    expect(legal.intro).toMatch(/aggregiert öffentlich zugängliche Veranstaltungsdaten/);
    expect(legal.sections.length).toBeGreaterThanOrEqual(3);
    expect(legal.updatedAt).toMatch(/^2026-\d\d$/);
  });
});

describe('Hilfen', () => {
  it('liest deutsche Datumsangaben', () => {
    expect(parseGermanDate(' 22. April 2026')).toBe('2026-04-22');
    expect(parseGermanDate('November 2026')).toBe('2026-11');
    expect(parseGermanDate('irgendwann')).toBeNull();
  });
  it('macht IDs aus Überschriften', () => {
    expect(sectionId('Angaben gemäß § 5 E-Commerce-Gesetz (ECG)')).toBe('angaben-gemaess-5-e-commerce-gesetz-ecg');
  });
});
