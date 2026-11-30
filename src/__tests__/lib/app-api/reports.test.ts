import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { REVIEW_WITHIN_HOURS, TARGETS, parseReport, reportMailLines } from '@/lib/app-api/reports';

const ID = '0b6e1c2a-1111-4000-8000-000000000001';

describe('parseReport', () => {
  it('nimmt gültige Meldungen an und kürzt die Notiz', () => {
    expect(parseReport({ targetType: 'message', targetId: ID.toUpperCase(), reason: 'spam', note: ` ${'x'.repeat(1200)} `, block: true })).toEqual({
      targetType: 'message',
      targetId: ID,
      reason: 'spam',
      note: 'x'.repeat(1000),
      block: true,
    });
  });

  it('weist Unbekanntes ab', () => {
    expect(parseReport({ targetType: 'event', targetId: ID, reason: 'spam' })).toHaveProperty('error');
    expect(parseReport({ targetType: 'photo', targetId: 'abc', reason: 'spam' })).toHaveProperty('error');
    expect(parseReport({ targetType: 'photo', targetId: ID, reason: 'langweilig' })).toHaveProperty('error');
    expect(parseReport(null)).toHaveProperty('error');
  });
});

describe('Meldungs-Mail', () => {
  it('nennt Art, Grund, Inhalt und die Frist', () => {
    const lines = reportMailLines(
      { targetType: 'feed_comment', targetId: ID, reason: 'harassment', note: 'bitte prüfen', block: false },
      { content: 'Du bist …' },
    );
    expect(lines).toEqual([
      'Kommentar gemeldet: Belästigung oder Hass',
      'Inhalt: Du bist …',
      'Notiz: bitte prüfen',
      `Prüfen binnen ${REVIEW_WITHIN_HOURS} Stunden: /admin/meldungen`,
    ]);
  });
});

describe('Ziele und Datenbank passen zusammen', () => {
  const sql = readFileSync('supabase/migrations/20261130150000_konto_loeschen_melden_blockieren.sql', 'utf8');

  it('jede Art steht im CHECK von content_reports', () => {
    for (const type of Object.keys(TARGETS)) expect(sql).toContain(`'${type}'`);
  });

  it('jede Inhalts-Tabelle mit Personenbezug ist gegen blockierte Personen abgesichert', () => {
    for (const [type, t] of Object.entries(TARGETS)) {
      if (type === 'profile' || type === 'group') continue;
      expect(sql).toMatch(new RegExp(`ON public\\.${t.table}\\s+AS RESTRICTIVE FOR SELECT`));
    }
  });

  it('Profil-Spalten der Meldung sind für angemeldete Nutzer lesbar (Spaltensperre 2026-11-21)', () => {
    expect(TARGETS.profile.columns.split(',').map(c => c.trim()).sort()).toEqual(['avatar_url', 'first_name', 'id', 'last_name']);
  });
});

describe('Routen sind im Repo', () => {
  // .gitignore schließt Verzeichnisse namens reports/ aus (Pipeline-Berichte);
  // am 30.11.2026 fehlten beide Routen deshalb im Deploy (404).
  it('Melden und Prüfung liegen als Dateien vor', () => {
    expect(existsSync('src/app/api/app/v1/reports/route.ts')).toBe(true);
    expect(existsSync('src/app/api/admin/reports/route.ts')).toBe(true);
  });
});
