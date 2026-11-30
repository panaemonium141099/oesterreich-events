'use client';

/**
 * /admin/meldungen — Meldungen aus der App prüfen (Zusage an die Stores:
 * Bearbeitung binnen 24 Stunden). Jede neue Meldung kommt zusätzlich als
 * Mail an die Betreiber-Adresse. Daten über /api/admin/reports.
 */
import { useCallback, useEffect, useState } from 'react';
import { Flag, Trash2, X } from 'lucide-react';
import { REASON_LABELS, REVIEW_WITHIN_HOURS, TARGETS, type ReportReason, type ReportTargetType } from '@/lib/app-api/reports';
import { DE_LOCALE } from '@/lib/site/intl';
import { EVENT_TZ } from '@/lib/utils/event-time';

interface Report {
  id: string;
  target_type: ReportTargetType;
  target_id: string;
  target_user_id: string | null;
  reason: ReportReason;
  note: string | null;
  snapshot: Record<string, unknown>;
  status: 'open' | 'removed' | 'dismissed';
  created_at: string;
  resolution_note: string | null;
}

const STATUS_LABEL = { open: 'offen', removed: 'entfernt', dismissed: 'abgelehnt' } as const;

function contentOf(s: Record<string, unknown>): string {
  return [s.content, s.caption, s.name, s.description, s.first_name && `${s.first_name} ${s.last_name ?? ''}`]
    .filter((x): x is string => typeof x === 'string' && x.trim() !== '')
    .join(' · ');
}

function hoursOpen(iso: string): number {
  return Math.floor((Date.now() - Date.parse(iso)) / 3_600_000);
}

export default function MeldungenPage() {
  const [reports, setReports] = useState<Report[]>([]);
  const [showAll, setShowAll] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await fetch(`/api/admin/reports?status=${showAll ? 'all' : 'open'}`);
    const body = await res.json().catch(() => ({}));
    if (!res.ok) setError(body.error ?? `Fehler ${res.status}`);
    setReports(body.reports ?? []);
    setLoading(false);
  }, [showAll]);

  useEffect(() => {
    load();
  }, [load]);

  const resolve = async (id: string, action: 'remove' | 'dismiss') => {
    if (action === 'remove' && !confirm('Inhalt wirklich löschen?')) return;
    setBusy(id);
    const res = await fetch('/api/admin/reports', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id, action }),
    });
    setBusy(null);
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      setError(body.error ?? `Fehler ${res.status}`);
      return;
    }
    load();
  };

  const fmt = (iso: string) =>
    new Date(iso).toLocaleString(DE_LOCALE, { timeZone: EVENT_TZ, dateStyle: 'short', timeStyle: 'short' });

  return (
    <div className="max-w-4xl">
      <div className="flex items-center gap-3 mb-2">
        <Flag className="w-6 h-6 text-red-400" />
        <h1 className="text-2xl font-bold">Meldungen</h1>
      </div>
      <p className="text-sm text-gray-400 mb-6">
        Gemeldete Inhalte aus der App. Zugesagt ist die Bearbeitung binnen {REVIEW_WITHIN_HOURS} Stunden.
      </p>
      <label className="flex items-center gap-2 text-sm text-gray-300 mb-4">
        <input type="checkbox" checked={showAll} onChange={e => setShowAll(e.target.checked)} />
        Auch erledigte zeigen
      </label>
      {error && <p className="text-red-400 text-sm mb-4">{error}</p>}
      {loading ? (
        <p className="text-gray-400">Lädt …</p>
      ) : reports.length === 0 ? (
        <p className="text-gray-400">Keine {showAll ? '' : 'offenen '}Meldungen.</p>
      ) : (
        <ul className="space-y-3">
          {reports.map(r => {
            const late = r.status === 'open' && hoursOpen(r.created_at) >= REVIEW_WITHIN_HOURS;
            return (
              <li key={r.id} className="rounded-lg border border-white/10 bg-white/5 p-4">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-semibold">{TARGETS[r.target_type]?.label ?? r.target_type}</span>
                  <span className="text-gray-400">{REASON_LABELS[r.reason] ?? r.reason}</span>
                  <span className="text-gray-500">{fmt(r.created_at)}</span>
                  <span className={late ? 'text-red-400 font-semibold' : 'text-gray-500'}>
                    {r.status === 'open' ? `offen seit ${hoursOpen(r.created_at)} h` : STATUS_LABEL[r.status]}
                  </span>
                </div>
                <p className="mt-2 text-gray-100 whitespace-pre-wrap break-words">{contentOf(r.snapshot) || '(kein Text)'}</p>
                {typeof r.snapshot.image_url === 'string' && (
                  <a className="text-sm text-blue-300 underline" href={r.snapshot.image_url} target="_blank" rel="noreferrer">
                    Bild ansehen
                  </a>
                )}
                {r.note && <p className="mt-1 text-sm text-gray-400">Notiz: {r.note}</p>}
                <p className="mt-1 text-xs text-gray-500">
                  Inhalt {r.target_id} · Person {r.target_user_id ?? 'unbekannt'}
                </p>
                {r.status === 'open' && (
                  <div className="mt-3 flex gap-2">
                    <button
                      onClick={() => resolve(r.id, 'remove')}
                      disabled={busy === r.id}
                      className="inline-flex items-center gap-1 rounded bg-red-600 px-3 py-1.5 text-sm hover:bg-red-500 disabled:opacity-50"
                    >
                      <Trash2 className="w-4 h-4" />
                      {r.target_type === 'profile' || r.target_type === 'group' ? 'Als erledigt markieren' : 'Inhalt entfernen'}
                    </button>
                    <button
                      onClick={() => resolve(r.id, 'dismiss')}
                      disabled={busy === r.id}
                      className="inline-flex items-center gap-1 rounded bg-white/10 px-3 py-1.5 text-sm hover:bg-white/20 disabled:opacity-50"
                    >
                      <X className="w-4 h-4" />
                      Ablehnen
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
