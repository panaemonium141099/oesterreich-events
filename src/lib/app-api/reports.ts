/**
 * Melden von Inhalten (`POST /api/app/v1/reports`, Store-Pflicht).
 *
 * Gemeldet werden kann nur, was die meldende Person selbst sehen darf: der
 * Inhalt wird mit ihren Rechten gelesen (RLS). Eine Kopie geht in
 * `content_reports.snapshot`, damit die Prüfung auch funktioniert, wenn der
 * Inhalt später gelöscht wird. Prüfung durch den Betreiber binnen
 * `REVIEW_WITHIN_HOURS` (Entscheidung 30.11.2026), Mail an die
 * Betreiber-Adresse über `notifyOperator`, Liste unter /admin/meldungen.
 *
 * Pur bis auf `TARGETS` (Tabellen und Spalten je Art).
 */
import { isEventId } from './signals';

export const REVIEW_WITHIN_HOURS = 24;

export const REPORT_REASONS = ['harassment', 'spam', 'illegal', 'impersonation', 'other'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export const REASON_LABELS: Record<ReportReason, string> = {
  harassment: 'Belästigung oder Hass',
  spam: 'Spam oder Betrug',
  illegal: 'Rechtswidriger Inhalt',
  impersonation: 'Gibt sich als jemand anderes aus',
  other: 'Anderer Grund',
};

/** Je Art: Tabelle, Spalte der Person, Spalten für die Kopie. */
export const TARGETS = {
  message: { table: 'direct_messages', owner: 'sender_id', columns: 'id, sender_id, content, image_url, created_at', label: 'Direktnachricht' },
  group_message: { table: 'group_messages', owner: 'user_id', columns: 'id, user_id, group_id, content, image_url, created_at', label: 'Gruppennachricht' },
  board_post: { table: 'group_pinboard_notes', owner: 'user_id', columns: 'id, user_id, group_id, content, image_url, created_at', label: 'Pinnwand-Eintrag' },
  feed_post: { table: 'activities', owner: 'user_id', columns: 'id, user_id, type, content, created_at', label: 'Beitrag im Feed' },
  feed_comment: { table: 'activity_comments', owner: 'user_id', columns: 'id, user_id, activity_id, content, created_at', label: 'Kommentar' },
  photo: { table: 'memory_photos', owner: 'uploaded_by', columns: 'id, uploaded_by, memory_id, image_url, caption, created_at', label: 'Foto' },
  profile: { table: 'profiles', owner: 'id', columns: 'id, first_name, last_name, avatar_url', label: 'Profil' },
  group: { table: 'groups', owner: 'created_by', columns: 'id, created_by, name, description, image_url', label: 'Gruppe' },
} as const;

export type ReportTargetType = keyof typeof TARGETS;

export interface ReportRequest {
  targetType: ReportTargetType;
  targetId: string;
  reason: ReportReason;
  note: string | null;
  block: boolean;
}

export const MAX_NOTE_LENGTH = 1000;

export function parseReport(body: unknown): ReportRequest | { error: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'JSON-Objekt erwartet' };
  const b = body as Record<string, unknown>;
  if (typeof b.targetType !== 'string' || !(b.targetType in TARGETS)) {
    return { error: `targetType: ${Object.keys(TARGETS).join(', ')}` };
  }
  if (!isEventId(b.targetId)) return { error: 'targetId: UUID erwartet' };
  if (typeof b.reason !== 'string' || !(REPORT_REASONS as readonly string[]).includes(b.reason)) {
    return { error: `reason: ${REPORT_REASONS.join(', ')}` };
  }
  let note: string | null = null;
  if (b.note != null) {
    if (typeof b.note !== 'string') return { error: 'note: Text erwartet' };
    note = b.note.trim().slice(0, MAX_NOTE_LENGTH) || null;
  }
  return {
    targetType: b.targetType as ReportTargetType,
    targetId: b.targetId.toLowerCase(),
    reason: b.reason as ReportReason,
    note,
    block: b.block === true,
  };
}

/** Text der Betreiber-Mail (ohne HTML; `notifyOperator` setzt den Rahmen). */
export function reportMailLines(r: ReportRequest, snapshot: Record<string, unknown>): string[] {
  const t = TARGETS[r.targetType];
  const content = [snapshot.content, snapshot.caption, snapshot.name, snapshot.description]
    .filter((x): x is string => typeof x === 'string' && x.trim() !== '')
    .join(' · ');
  return [
    `${t.label} gemeldet: ${REASON_LABELS[r.reason]}`,
    content ? `Inhalt: ${content.slice(0, 300)}` : null,
    r.note ? `Notiz: ${r.note}` : null,
    `Prüfen binnen ${REVIEW_WITHIN_HOURS} Stunden: /admin/meldungen`,
  ].filter((x): x is string => x !== null);
}
