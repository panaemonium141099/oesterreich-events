import { describe, expect, it } from 'vitest';
import { helpItems, parseContact } from '@/lib/app-api/help';

describe('Hilfe', () => {
  it('jede Frage hat eine eindeutige ID und eine Antwort ohne Gedankenstrich', () => {
    const items = helpItems();
    expect(new Set(items.map(i => i.id)).size).toBe(items.length);
    for (const i of items) {
      expect(i.answerMarkdown.length).toBeGreaterThan(40);
      expect(i.answerMarkdown).not.toMatch(/ [–—] /);
    }
  });

  it('nennt die Ruhezeit und die Prüffrist aus den Regeln', () => {
    const text = JSON.stringify(helpItems());
    expect(text).toContain('Zwischen 22 und 6 Uhr');
    expect(text).toContain('binnen 24 Stunden');
  });
});

describe('parseContact', () => {
  it('nimmt gültige Nachrichten an', () => {
    expect(parseContact({ topic: 'event_error', message: '  Das Konzert ist abgesagt.  ', email: 'a@b.at', device: 'Pixel 8, App 1.2' })).toEqual({
      topic: 'event_error',
      message: 'Das Konzert ist abgesagt.',
      email: 'a@b.at',
      device: 'Pixel 8, App 1.2',
    });
  });

  it('weist Unsinn ab', () => {
    expect(parseContact({ topic: 'spam', message: 'x'.repeat(20) })).toHaveProperty('error');
    expect(parseContact({ topic: 'other', message: 'kurz' })).toHaveProperty('error');
    expect(parseContact({ topic: 'other', message: 'x'.repeat(5000) })).toHaveProperty('error');
    expect(parseContact({ topic: 'other', message: 'x'.repeat(20), email: 'keine-adresse' })).toHaveProperty('error');
  });
});
