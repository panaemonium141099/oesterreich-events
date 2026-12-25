/**
 * Bühne der Startseite: Motiv je Tag, Bilddatei und Bildnachweis je Motiv,
 * Zeilenteilung des Slogans.
 */
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LANDMARKS, landmarkOfDay, posterLines } from '@/lib/landing/landmark';

describe('landmarkOfDay', () => {
  it('wechselt von Tag zu Tag und bleibt innerhalb eines Tages gleich', () => {
    const a = landmarkOfDay('2026-12-25', 'AT');
    expect(landmarkOfDay('2026-12-25', 'AT')).toBe(a);
    expect(landmarkOfDay('2026-12-26', 'AT')).not.toBe(a);
    expect(landmarkOfDay('2026-12-27', 'AT')).toBe(a);
  });

  it('zeigt auf der deutschen Seite nur deutsche Motive', () => {
    expect(LANDMARKS.DE).toContain(landmarkOfDay('2026-12-25', 'DE'));
    expect(landmarkOfDay('kein datum', 'DE')).toBe(LANDMARKS.DE[0]);
  });

  it('jedes Motiv hat eine Datei und denselben Nachweis wie /bildnachweis', () => {
    const credits = JSON.parse(readFileSync('src/content/image-credits.json', 'utf8')) as
      { slug: string; country?: string; creator: string; license_url: string; source: string }[];
    for (const [country, list] of Object.entries(LANDMARKS)) {
      for (const l of list) {
        expect(existsSync(`public${l.src}`), l.slug).toBe(true);
        const c = credits.find(x => x.slug === l.slug && (x.country ?? 'AT') === country);
        expect(c, l.slug).toMatchObject({ creator: l.creator, license_url: l.licenseUrl, source: l.sourceUrl });
      }
    }
  });
});

describe('posterLines', () => {
  it('teilt in zwei möglichst gleich lange Zeilen', () => {
    expect(posterLines('Bleib ned daham.')).toEqual(['Bleib ned', 'daham.']);
    expect(posterLines("Don't just stay home.")).toEqual(["Don't just", 'stay home.']);
    expect(posterLines('Was ist heute los?')).toEqual(['Was ist', 'heute los?']);
    expect(posterLines('Servus')).toEqual(['Servus']);
  });
});
