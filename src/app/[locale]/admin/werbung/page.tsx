'use client';

/**
 * /admin/werbung: Schalter, Verlauf und Tageswerte der Werbung (docs/ADS.md).
 * Änderungen gelten binnen einer Minute, jede ergibt eine Zeile im Verlauf.
 */
import { useCallback, useEffect, useState } from 'react';
import { DE_LOCALE } from '@/lib/site/intl';
import { EVENT_TZ } from '@/lib/utils/event-time';

interface Flags { global: boolean; units: Record<string, boolean> }
interface Version { id: number; valid_from: string; flags: Flags; account: Record<string, unknown> | null; note: string; release: string | null }
interface Daily {
  day: string; page_type: string; bot_class: string; init_attempts: number; ad_views: number;
  states: Record<string, number>; reasons: Record<string, number>;
}
interface Status {
  builtIn: boolean;
  release: string;
  units: Array<{ key: string; label: string; released: boolean }>;
  current: Version | null;
  history: Version[];
  signatures: Array<{ ua: string; country: string; stage: string; restrict_ads: boolean; expires_at: string }>;
  daily: Daily[];
  deviceAdFree: boolean;
}

const time = (iso: string) => new Date(iso).toLocaleString(DE_LOCALE, { timeZone: EVENT_TZ, dateStyle: 'short', timeStyle: 'short' });

function describe(flags: Flags): string {
  if (!flags.global) return 'alles aus';
  const on = Object.entries(flags.units ?? {}).filter(([, v]) => v).map(([k]) => k);
  return on.length ? on.join(', ') : 'kein Block an';
}

function perDay(rows: Daily[]) {
  const days = new Map<string, { attempts: number; bots: number; filled: number; empty: number; refused: number }>();
  for (const r of rows) {
    const d = days.get(r.day) ?? { attempts: 0, bots: 0, filled: 0, empty: 0, refused: 0 };
    d.attempts += r.init_attempts;
    if (r.bot_class !== 'unauffaellig') d.bots += r.init_attempts;
    d.filled += r.states.gefuellt ?? 0;
    d.empty += r.states.leer ?? 0;
    d.refused += r.states.nicht_faehig ?? 0;
    days.set(r.day, d);
  }
  return [...days.entries()];
}

const card = 'rounded-lg border border-white/10 bg-white/[0.03] p-5 mb-6';
const button = 'rounded-lg bg-white/10 px-4 py-2 text-sm hover:bg-white/20 disabled:opacity-50';

export default function WerbungPage() {
  const [status, setStatus] = useState<Status | null>(null);
  const [flags, setFlags] = useState<Flags | null>(null);
  const [note, setNote] = useState('');
  const [limited, setLimited] = useState(false);
  const [link, setLink] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch('/api/admin/ads', { cache: 'no-store' });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      setMessage(body.error ?? `Fehler ${res.status}`);
      return;
    }
    setStatus(body);
    setLimited(body.current?.account?.limit === 'eingeschraenkt');
    setFlags(body.current?.flags ?? { global: false, units: {} });
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const savedLimit = status?.current?.account?.limit === 'eingeschraenkt';
  const save = async (next: Flags, text: string) => {
    setBusy(true);
    setMessage(null);
    const res = await fetch('/api/admin/ads', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      // Der Kontostand geht nur mit, wenn er hier geändert wurde.
      body: JSON.stringify({ flags: next, note: text, ...(limited !== savedLimit && { limited }) }),
    });
    const body = await res.json().catch(() => ({}));
    setMessage(res.ok ? 'Gespeichert. Gilt binnen einer Minute.' : body.error ?? `Fehler ${res.status}`);
    if (res.ok) setNote('');
    await load();
    setBusy(false);
  };

  const createLink = async () => {
    setBusy(true);
    const res = await fetch('/api/admin/ads', { method: 'PUT' });
    const body = await res.json().catch(() => ({}));
    if (res.ok) setLink(body.url);
    else setMessage(body.error ?? `Fehler ${res.status}`);
    setBusy(false);
  };

  if (!status || !flags) return <p className="text-white/60">{message ?? 'Lädt …'}</p>;

  return (
    <div className="max-w-4xl">
      <h1 className="text-2xl font-semibold mb-1">Werbung</h1>
      <p className="text-sm text-white/60 mb-6">
        Aktuell: {status.current ? describe(status.current.flags) : 'keine Konfiguration, alles aus'}
        {!status.builtIn && ' (in diesem Build ausgeschaltet)'}. Softwarestand {status.release}.
      </p>
      {message && <p role="status" className="mb-4 rounded-lg bg-white/10 px-4 py-3 text-sm">{message}</p>}

      <section className={card}>
        <h2 className="text-lg font-medium mb-3">Schalter</h2>
        <label className="flex items-center gap-3 py-1">
          <input type="checkbox" checked={flags.global} onChange={(e) => setFlags({ ...flags, global: e.target.checked })} />
          Werbung insgesamt
        </label>
        {status.units.map((u) => (
          <label key={u.key} className="flex items-center gap-3 py-1 pl-6">
            <input
              type="checkbox"
              disabled={!u.released}
              checked={u.released && flags.units[u.key] === true}
              onChange={(e) => setFlags({ ...flags, units: { ...flags.units, [u.key]: e.target.checked } })}
            />
            {u.label}
            {!u.released && <span className="text-sm text-white/50">im Code gesperrt, siehe docs/ADS.md</span>}
          </label>
        ))}
        <label className="mt-4 flex items-center gap-3 py-1">
          <input type="checkbox" checked={limited} onChange={(e) => setLimited(e.target.checked)} />
          Google schränkt die Auslieferung gerade ein (steht im AdSense-Konto auf der Startseite)
        </label>
        <label className="block mt-4 text-sm text-white/70" htmlFor="ads-note">Was ändert sich und warum?</label>
        <input
          id="ads-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500}
          className="mt-1 w-full rounded-lg border border-white/15 bg-black px-3 py-2 text-sm"
        />
        <div className="mt-4 flex flex-wrap gap-3">
          <button type="button" className={button} disabled={busy || note.trim().length < 3} onClick={() => save(flags, note.trim())}>
            Speichern
          </button>
          <button
            type="button" disabled={busy || status.current?.flags.global === false}
            className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium hover:bg-red-500 disabled:opacity-50"
            onClick={() => save({ ...(status.current?.flags ?? flags), global: false }, note.trim() || 'Notaus über /admin/werbung')}
          >
            Alle Anzeigen sofort aus
          </button>
        </div>
      </section>

      <section className={card}>
        <h2 className="text-lg font-medium mb-2">Werbefreie Geräte</h2>
        <p className="text-sm text-white/70 mb-3">
          Dieses Gerät ist {status.deviceAdFree ? 'werbefrei, auch nach dem Abmelden.' : 'noch nicht als werbefrei markiert. Öffne dafür einen neuen Link hier im Browser.'}
        </p>
        <button type="button" className={button} disabled={busy} onClick={createLink}>Link für ein weiteres Gerät erstellen</button>
        {link && (
          <p className="mt-3 text-sm">
            Gilt sieben Tage:
            <input readOnly value={link} onFocus={(e) => e.target.select()} aria-label="Link für werbefreie Geräte"
              className="mt-1 w-full rounded-lg border border-white/15 bg-black px-3 py-2 font-mono text-xs" />
          </p>
        )}
      </section>

      <section className={card}>
        <h2 className="text-lg font-medium mb-1">Letzte 14 Tage</h2>
        <p className="text-sm text-white/60 mb-3">Eigene Messung. Ein Versuch ist keine Google-Impression.</p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-white/60">
              <tr><th className="py-1 pr-4">Tag</th><th className="pr-4">Versuche</th><th className="pr-4">davon Bots</th><th className="pr-4">gefüllt</th><th className="pr-4">leer</th><th>ohne Werbung</th></tr>
            </thead>
            <tbody>
              {perDay(status.daily).map(([day, d]) => (
                <tr key={day} className="border-t border-white/10">
                  <td className="py-1 pr-4">{day}</td><td>{d.attempts}</td><td>{d.bots}</td><td>{d.filled}</td><td>{d.empty}</td><td>{d.refused}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className={card}>
        <h2 className="text-lg font-medium mb-3">Eingeschränkte Kennungen ({status.signatures.filter((s) => s.restrict_ads).length})</h2>
        <ul className="space-y-2 text-sm">
          {status.signatures.map((s) => (
            <li key={`${s.ua}|${s.country}`}>
              <span className="text-white/60">{s.stage}, {s.country === '*' ? 'außerhalb AT, DE, CH' : s.country}, bis {time(s.expires_at)}</span>
              <br /><span className="break-all">{s.ua}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className={card}>
        <h2 className="text-lg font-medium mb-3">Verlauf</h2>
        <ol className="space-y-3 text-sm">
          {status.history.map((v) => (
            <li key={v.id}>
              <span className="text-white/60">Nr. {v.id}, ab {time(v.valid_from)}{v.release ? `, Stand ${v.release}` : ''}: {describe(v.flags)}{v.account?.limit === 'eingeschraenkt' ? ', von Google eingeschränkt' : ''}</span>
              <br />{v.note}
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
