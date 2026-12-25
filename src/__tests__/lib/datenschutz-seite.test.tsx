/**
 * Die Datenschutzerklärung nennt nur, was es gibt, und das für beide Seiten:
 * tests.yml lässt diese Datei zusätzlich mit SITE_COUNTRY=DE laufen.
 */
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import DatenschutzPage from '@/app/[locale]/datenschutz/page';
import { hasFeature } from '@/lib/site/features';

const text = renderToStaticMarkup(<DatenschutzPage />).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('Datenschutzerklärung', () => {
  it('nennt den Betrieb, wie er ist, und keine abgeschafften Dienste', () => {
    expect(text).not.toMatch(/Vercel|Frankfurt|Supabase Inc/);
    expect(text).toContain('Helsinki');
    for (const name of ['Hetzner', 'Cloudflare', 'Brevo', 'Mapbox', 'OpenAI', 'Open-Meteo', 'Eventim', 'Booking.com']) expect(text).toContain(name);
    expect(readFileSync('package.json', 'utf8')).not.toContain('@vercel/analytics');
  });

  it('beschreibt nur Funktionen, die diese Seite hat', () => {
    expect(text.includes('Event-Newsletter')).toBe(hasFeature('newsletter'));
    expect(text.includes('Newsletter und Antworten')).toBe(hasFeature('newsletter'));
    expect(text.includes('Nominatim')).toBe(hasFeature('social'));
    expect(text).toMatch(/Benachrichtigungen(, Newsletter)? und Antworten auf Anfragen/);
  });

  it('kommt ohne Gedankenstriche aus', () => {
    expect(text).not.toMatch(/[—–]/);
  });
});
