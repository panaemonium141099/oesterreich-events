import { describe, it, expect } from 'vitest';
import {
  validateSubmission,
  cleanUrl,
  cleanMultiline,
  toInstant,
  MAX_DESCRIPTION_LENGTH,
} from '@/lib/inserate/submission';

/** Referenzzeitpunkt für alle Tests: 1. Juni 2026, 12:00 UTC. */
const NOW = new Date('2026-06-01T12:00:00Z');

/** Minimal gültige Einreichung — einzelne Felder werden pro Test überschrieben. */
function base(overrides: Record<string, unknown> = {}) {
  return {
    title: 'Sommerfest im Schlosspark',
    startDate: '2026-07-15',
    startTime: '19:00',
    city: 'Eisenstadt',
    submitterType: 'company',
    company: 'Musikverein Musterdorf',
    contactName: 'Max Mustermann',
    email: 'max@musterdorf.at',
    rightsConfirmed: true,
    ...overrides,
  };
}

describe('toInstant', () => {
  it('interpretiert Datum + Uhrzeit als Wiener Ortszeit (Sommerzeit, UTC+2)', () => {
    expect(toInstant('2026-07-15', '19:00')).toBe('2026-07-15T17:00:00.000Z');
  });

  it('interpretiert Datum + Uhrzeit im Winter als UTC+1', () => {
    expect(toInstant('2026-01-15', '19:00')).toBe('2026-01-15T18:00:00.000Z');
  });

  it('setzt ohne Uhrzeit Mitternacht Wiener Zeit an — keine Platzhalter-Uhrzeit', () => {
    // 00:00 Wien im Sommer = 22:00 UTC am Vortag. Entscheidend: der
    // Wiener Kalendertag bleibt der 15.07., nicht der 14.07.
    const instant = toInstant('2026-07-15', null);
    expect(instant).toBe('2026-07-14T22:00:00.000Z');
    const viennaDay = new Date(instant!).toLocaleDateString('de-AT', {
      timeZone: 'Europe/Vienna',
    });
    expect(viennaDay).toContain('15');
  });

  it('lehnt ein unbrauchbares Datum ab', () => {
    expect(toInstant('15.07.2026', '19:00')).toBeNull();
  });
});

describe('cleanUrl', () => {
  it('ergänzt ein fehlendes Schema', () => {
    expect(cleanUrl('www.musterdorf.at')).toBe('https://www.musterdorf.at/');
  });

  it('lässt https durch', () => {
    expect(cleanUrl('https://musterdorf.at/fest')).toBe('https://musterdorf.at/fest');
  });

  it('verwirft javascript:-URLs', () => {
    // Landete sonst ungefiltert in href/src der öffentlichen Detailseite.
    expect(cleanUrl('javascript:alert(1)')).toBeNull();
  });

  it('verwirft data:-URLs', () => {
    expect(cleanUrl('data:text/html,<script>alert(1)</script>')).toBeNull();
  });

  it('verwirft Werte ohne Punkt im Hostnamen', () => {
    expect(cleanUrl('localhost')).toBeNull();
  });

  it('macht aus Leerstring null', () => {
    expect(cleanUrl('   ')).toBeNull();
  });
});

describe('validateSubmission — Pflichtfelder', () => {
  it('nimmt eine vollständige Einreichung an', () => {
    const result = validateSubmission(base(), NOW);
    expect(result.ok).toBe(true);
  });

  it('lehnt einen zu kurzen Titel ab', () => {
    const result = validateSubmission(base({ title: 'Ab' }), NOW);
    expect(result).toMatchObject({ ok: false, field: 'title' });
  });

  it('verlangt eine E-Mail-Adresse mit Domain', () => {
    const result = validateSubmission(base({ email: 'max@localhost' }), NOW);
    expect(result).toMatchObject({ ok: false, field: 'email' });
  });

  it('verlangt bei submitterType=company einen Firmennamen', () => {
    const result = validateSubmission(base({ company: '  ' }), NOW);
    expect(result).toMatchObject({ ok: false, field: 'company' });
  });

  it('verlangt bei submitterType=person KEINEN Firmennamen', () => {
    const result = validateSubmission(
      base({ submitterType: 'person', company: '' }),
      NOW,
    );
    expect(result.ok).toBe(true);
  });

  it('verlangt einen Ort', () => {
    // Ohne Ort keine geocodierbare Adresse — und ohne Koordinaten ist ein
    // freigegebenes Inserat in Liste, Karte und Suche unsichtbar.
    const result = validateSubmission(base({ city: '' }), NOW);
    expect(result).toMatchObject({ ok: false, field: 'city' });
  });

  it('verlangt die Rechtebestätigung', () => {
    const result = validateSubmission(base({ rightsConfirmed: false }), NOW);
    expect(result).toMatchObject({ ok: false, field: 'rightsConfirmed' });
  });
});

describe('validateSubmission — Termin', () => {
  it('lehnt einen Termin in der Vergangenheit ab', () => {
    const result = validateSubmission(base({ startDate: '2026-05-01' }), NOW);
    expect(result).toMatchObject({ ok: false, field: 'startDate' });
  });

  it('akzeptiert den laufenden Tag (12-h-Toleranz)', () => {
    // 01.06.2026, 00:00 Wien = 31.05. 22:00 UTC — 14 h vor NOW, aber der
    // Kalendertag läuft noch.
    const result = validateSubmission(
      base({ startDate: '2026-06-01', startTime: '08:00' }),
      NOW,
    );
    expect(result.ok).toBe(true);
  });

  it('lehnt ein Ende vor dem Beginn ab', () => {
    const result = validateSubmission(
      base({ endDate: '2026-07-15', endTime: '17:00' }),
      NOW,
    );
    expect(result).toMatchObject({ ok: false, field: 'endDate' });
  });

  it('akzeptiert ein mehrtägiges Fest', () => {
    const result = validateSubmission(
      base({ endDate: '2026-07-17', endTime: '23:00' }),
      NOW,
    );
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.end_date).toBe('2026-07-17T21:00:00.000Z');
  });

  it('ignoriert bei isAllDay die Uhrzeiten', () => {
    const result = validateSubmission(
      base({ isAllDay: true, startTime: '19:00' }),
      NOW,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.is_all_day).toBe(true);
      expect(result.value.start_date).toBe('2026-07-14T22:00:00.000Z');
    }
  });
});

describe('validateSubmission — Vokabular', () => {
  it('übernimmt eine Kategorie aus der Taxonomie', () => {
    const result = validateSubmission(base({ category: 'Musik' }), NOW);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.category).toBe('Musik');
  });

  it('ersetzt eine erfundene Kategorie durch Sonstiges', () => {
    // Eine freie Kategorie wäre in keinem Filter und auf keiner
    // Themenseite auffindbar.
    const result = validateSubmission(base({ category: 'Techno-Rave' }), NOW);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.category).toBe('Sonstiges');
  });

  it('übernimmt ein gültiges Bundesland und normalisiert die Schreibweise', () => {
    const result = validateSubmission(base({ bundesland: 'Burgenland' }), NOW);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.bundesland).toBe('burgenland');
  });

  it('verwirft ein unbekanntes Bundesland zu null', () => {
    const result = validateSubmission(base({ bundesland: 'Bayern' }), NOW);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.bundesland).toBeNull();
  });

  it('verwirft eine PLZ, die keine vierstellige Zahl ist', () => {
    const result = validateSubmission(base({ postalCode: 'A-7000' }), NOW);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.postal_code).toBeNull();
  });
});

describe('validateSubmission — Ableitungen', () => {
  it('setzt den Veranstalter auf die Firma, wenn nicht angegeben', () => {
    const result = validateSubmission(base(), NOW);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.organizer).toBe('Musikverein Musterdorf');
  });

  it('fällt bei Privatpersonen auf den Ansprechpartner zurück', () => {
    const result = validateSubmission(
      base({ submitterType: 'person', company: '' }),
      NOW,
    );
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.organizer).toBe('Max Mustermann');
  });

  it('verwirft eine unbrauchbare Bild-URL, ohne die Einreichung zu kippen', () => {
    const result = validateSubmission(base({ imageUrl: 'javascript:alert(1)' }), NOW);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.image_url).toBeNull();
  });
});

describe('cleanMultiline — Absätze sind Inhalt, nicht Deko', () => {
  it('erhält Absätze', () => {
    // Line-up, Uhrzeiten und Preise stehen in der Beschreibung
    // untereinander. Gingen die Umbrüche verloren, entstünde die
    // Textwand, die am 2026-09-07 auf der Detailseite stand.
    const text = ['Oben ab 21:50 Uhr', '', 'Unten ab 00:30 Uhr', 'Eintritt: 12 EUR'].join('\n');
    expect(cleanMultiline(text, 1000)).toBe(text);
  });

  it('vereinheitlicht Windows-Zeilenenden', () => {
    // Sonst zählt jeder Umbruch doppelt gegen das Zeichenlimit.
    expect(cleanMultiline('Zeile 1\r\nZeile 2', 1000)).toBe('Zeile 1\nZeile 2');
  });

  it('reduziert mehr als eine Leerzeile am Stück', () => {
    expect(cleanMultiline('A\n\n\n\n\nB', 1000)).toBe('A\n\nB');
  });

  it('entfernt Leerraum am Zeilenende und am Textrand', () => {
    // `trim()` greift auf den ganzen Text, nimmt also auch die Einrückung
    // der ERSTEN Zeile mit; die Einrückung der Folgezeilen bleibt stehen.
    expect(cleanMultiline('  A   \n  B  \n\n  ', 1000)).toBe('A\n  B');
  });

  it('macht aus reinem Leerraum null', () => {
    expect(cleanMultiline('   \n\n  ', 1000)).toBeNull();
  });
});

describe('Beschreibungslänge', () => {
  it('lässt ein volles Line-up durch, das am alten 5.000-Zeichen-Limit zerbrach', () => {
    // Eine echte Einreichung war exakt 5.000 Zeichen lang und endete
    // mitten im Wort ("Zha" statt "Zhané").
    const result = validateSubmission(base({ description: 'A'.repeat(9000) }), NOW);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.description).toHaveLength(9000);
  });

  it('kappt erst an der neuen Obergrenze', () => {
    const result = validateSubmission(
      base({ description: 'A'.repeat(MAX_DESCRIPTION_LENGTH + 500) }),
      NOW,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.description).toHaveLength(MAX_DESCRIPTION_LENGTH);
    }
  });

  it('behält die Absatzstruktur einer echten Einreichung bei', () => {
    const eingereicht = [
      '2000er Party & 2010er Party in Wien auf zwei Floors',
      'Samstag, 19. September 2026, ab 21:50 Uhr | 18+',
      '',
      'Oben ab 21:50 Uhr: 2000s Club',
      'Unten ab 00:30 Uhr: 2010s Club',
    ].join('\n');
    const result = validateSubmission(base({ description: eingereicht }), NOW);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.description).toBe(eingereicht);
  });
});

describe('validateSubmission je Land der Seite', () => {
  const de = (overrides: Record<string, unknown> = {}) =>
    validateSubmission(base({ city: 'Köln', postalCode: '50667', bundesland: 'nordrhein-westfalen', ...overrides }), NOW, 'DE');

  it('nimmt auf lasstreffen.de fünfstellige Postleitzahlen und die 16 Länder', () => {
    const result = de();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.postal_code).toBe('50667');
    expect(result.value.bundesland).toBe('nordrhein-westfalen');
    expect(result.value.country).toBe('DE');
  });

  it('liest das deutsche Land auch aus dem Namen', () => {
    const result = de({ bundesland: 'Baden-Württemberg' });
    expect(result.ok && result.value.bundesland).toBe('baden-wuerttemberg');
  });

  it('verwirft auf lasstreffen.de vierstellige Postleitzahlen und österreichische Bundesländer', () => {
    const result = de({ postalCode: '7000', bundesland: 'burgenland' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.postal_code).toBeNull();
    expect(result.value.bundesland).toBeNull();
  });

  it('bleibt ohne Angabe österreichisch: vierstellige PLZ, Land AT', () => {
    const result = validateSubmission(base({ postalCode: '7000', bundesland: 'burgenland' }), NOW);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.postal_code).toBe('7000');
    expect(result.value.bundesland).toBe('burgenland');
    expect(result.value.country).toBe('AT');
    const fuenf = validateSubmission(base({ postalCode: '50667' }), NOW);
    expect(fuenf.ok && fuenf.value.postal_code).toBeNull();
  });
});
