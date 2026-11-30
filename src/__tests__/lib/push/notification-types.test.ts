/**
 * Wächter: jede Art, die der Code in `notifications` schreibt, steht in der
 * Prüfung `notifications_type_check`. Bis 30.11.2026 scheiterten
 * Erinnerungen an gemerkte Events, Kommentare und gemeldete Kommentare
 * still an dieser Liste.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const sql = readFileSync('supabase/migrations/20261130190000_notifications_arten.sql', 'utf8');
const allowed = new Set([...sql.matchAll(/'([a-z0-9_]+)'/g)].map(m => m[1]));

const WRITTEN = [
  // src/lib/push/dispatch.ts
  'plan_reminder_7d', 'plan_reminder_1d', 'plan_reminder_3h',
  // src/app/api/cron/send-reminders/route.ts
  'saved_event_reminder_7d', 'saved_event_reminder_1d',
  // src/app/api/comments/[id]/report/route.ts
  'comment_report',
  // Feed-Kommentare (ActivityPageClient, InlineCommentInput)
  'comment',
  // Gruppen, Alben, Künstler
  'group_invite', 'group_message', 'memory_created', 'spotify_match',
];

describe('notifications_type_check', () => {
  it('erlaubt jede Art, die der Code schreibt', () => {
    expect(WRITTEN.filter(t => !allowed.has(t))).toEqual([]);
  });

  it('die Cron-Route schreibt genau die erlaubten Erinnerungsarten', () => {
    const cron = readFileSync('src/app/api/cron/send-reminders/route.ts', 'utf8');
    for (const t of cron.match(/'saved_event_reminder_[0-9a-z]+'/g) ?? []) {
      expect(allowed.has(t.slice(1, -1))).toBe(true);
    }
  });
});
