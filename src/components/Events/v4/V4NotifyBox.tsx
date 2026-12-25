'use client';

/**
 * V4NotifyBox: Erinnerung zu diesem Event, als Streifen unter dem Inhalt.
 *
 *   nicht eingeloggt: E-Mail eintragen, doppeltes Opt-in per
 *     Bestätigungsmail (POST /api/event-reminder/subscribe), kein Konto
 *     nötig. Die Zeitpunkte erscheinen, sobald jemand das Feld benutzt.
 *   eingeloggt: merken, Erinnerungen laufen über die Profil-Einstellungen.
 *
 * Die Zeitpunkte sind die Fenster des Crons send-reminders (Spalte
 * event_email_reminders.windows).
 */

import { useState, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { hasFeature } from '@/lib/site/features';
import { useAuth } from '@/lib/supabase/auth-context';
import { V4SaveButton } from './V4SaveButton';
import { trackEvent } from '@/lib/analytics';
import { BTN_OUTLINE, BTN_PRIMARY } from './action-styles';

/** Muss mit ALLOWED_WINDOWS in /api/event-reminder/subscribe uebereinstimmen. */
const WINDOWS = [
  { key: '7d', label: 'notify7d' },
  { key: '2d', label: 'notify2d' },
  { key: 'day', label: 'notifyDay' },
] as const;

// Erinnerung per E-Mail ohne Konto: Säule newsletter (/api/event-reminder).
// Ohne sie führt der Weg für Anonyme über das Konto.
const CAN_REMIND = hasFeature('newsletter');
const HAS_ACCOUNT = hasFeature('account');

interface V4NotifyBoxProps {
  eventId: string;
  /** Startzeit. Ist sie vorbei, tritt an die Stelle des Formulars ein
   *  Hinweis — die API lehnt Erinnerungen auf vergangene Events ab
   *  (404), ein Formular waere dort also eine Sackgasse. */
  startDate?: string | null;
  /** Ende, falls bekannt. Mehrtaegige Events gelten erst danach als
   *  vorbei; ohne Angabe zaehlt die Startzeit. */
  endDate?: string | null;
}

export function V4NotifyBox({ eventId, startDate, endDate }: V4NotifyBoxProps) {
  const t = useTranslations('EventDetail');
  const { user, loading: authLoading } = useAuth();
  const pathname = usePathname();
  const [email, setEmail] = useState('');
  const [picked, setPicked] = useState<string[]>(['2d', 'day']);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Vorbei schon ab dem Ende des Termins; der große Hinweis der Seite kommt
  // erst 24 Stunden später (isPast in page.tsx).
  const over = endDate ?? startDate;
  const isOver = !!over && new Date(over) < new Date();

  const toggle = (key: string) =>
    setPicked((cur) => (cur.includes(key) ? cur.filter((k) => k !== key) : [...cur, key]));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (picked.length === 0) {
      setError(t('notifyPick'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/event-reminder/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, eventId, windows: picked }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? t('notifyError'));
        return;
      }
      trackEvent('event_reminder_subscribe', { id: eventId, windows: picked.join(',') });
      setDone(data.message ?? t('notifyDone'));
    } catch {
      setError(t('notifyError'));
    } finally {
      setBusy(false);
    }
  }

  // Solange die Session laedt, nichts rendern — sonst blitzt das
  // E-Mail-Formular kurz auf, obwohl der Besucher eingeloggt ist.
  // Der Vorbei-Hinweis haengt nicht an der Session und wird davor gerendert.
  if (isOver) {
    return (
      <Strip state="notify-past" title={t('pastTitle')} text={t('pastText')}>
        <a href="#similar-events" data-track="past_event_similar" data-track-id={eventId} className={'inline-flex max-md:w-full ' + BTN_OUTLINE}>
          {t('similarEvents')}
        </a>
      </Strip>
    );
  }

  if (authLoading) return null;
  // Weder E-Mail-Erinnerung noch Konto: nichts anzubieten.
  if (!user && !CAN_REMIND && !HAS_ACCOUNT) return null;

  if (user) {
    // Der Cron send-reminders schickt für gemerkte Events zwei Erinnerungen,
    // 7 Tage und 1 Tag vorher (notification_preferences).
    return (
      <Strip state="notify" title={t('notifyTitle')} text={t('notifyUser')}>
        <V4SaveButton eventId={eventId} variant="outline"/>
        <a href="/settings/notifications" className="text-[14px] text-[var(--v4-ink-70)] underline underline-offset-2 hover:text-white">{t('notifySettings')}</a>
      </Strip>
    );
  }

  if (!CAN_REMIND) {
    return (
      <Strip state="notify" title={t('notifyTitle')} text={t('notifyLoginText')}>
        <a href={`/auth/login?redirect=${encodeURIComponent(pathname ?? '/')}`} data-track="notify_login" data-track-id={eventId} className={'inline-flex max-md:w-full ' + BTN_PRIMARY}>
          {t('notifyLogin')}
        </a>
      </Strip>
    );
  }

  if (done) return <Strip state="notify" title={t('notifyTitle')} text={done}/>;

  return (
    <Strip state="notify" title={t('notifyTitle')} text={t('notifyText')}>
      <form onSubmit={submit} className="w-full md:w-[470px]">
        <div className="flex flex-col gap-2.5 md:flex-row md:gap-3">
          <label htmlFor="notify-email" className="sr-only">{t('notifyEmail')}</label>
          <input
            id="notify-email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onFocus={() => setTouched(true)}
            onChange={(e) => setEmail(e.target.value)}
            placeholder={t('anonEmailPlaceholder')}
            /* 16px: alles darunter löst auf iOS den Auto-Zoom aus. */
            className="h-[50px] min-w-0 shrink-0 md:flex-1 md:shrink rounded-[11px] border-0 bg-white px-4 text-[16px] text-[#0a0a0c] outline-none placeholder:text-[#5a5a60] focus-visible:ring-[3px] focus-visible:ring-[var(--v4-brand)]"
          />
          <button type="submit" disabled={busy} data-track="event_reminder_submit" data-track-id={eventId} className={'inline-flex disabled:opacity-60 ' + BTN_PRIMARY}>
            {busy ? t('notifyBusy') : t('notifySubmit')}
          </button>
        </div>
        {touched && (
          <>
            <fieldset className="m-0 mt-3 border-0 p-0">
              <legend className="sr-only">{t('notifyWhen')}</legend>
              <div className="flex flex-wrap gap-x-5 gap-y-2">
                {WINDOWS.map((w) => (
                  <label key={w.key} className="flex cursor-pointer items-center gap-2 text-[14.5px] text-[var(--v4-ink)]">
                    <input type="checkbox" checked={picked.includes(w.key)} onChange={() => toggle(w.key)} className="h-[18px] w-[18px] shrink-0 accent-[#c8553d]"/>
                    {t(w.label)}
                  </label>
                ))}
              </div>
            </fieldset>
            <p className="m-0 mt-2.5 text-[13px] leading-snug text-[var(--v4-ink-50)]">{t('notifySmall')}</p>
          </>
        )}
        {error && <p role="alert" className="m-0 mt-2 text-[14px] text-[var(--v4-brand-soft)]">{error}</p>}
      </form>
    </Strip>
  );
}

function Strip({ state, title, text, children }: { state: string; title: string; text: string; children?: ReactNode }) {
  return (
    <div data-v4-side-box={state} className="mt-10 grid gap-4 border-y border-[var(--v4-hairline-2)] py-[26px] md:mt-[60px] md:grid-cols-[minmax(0,1fr)_auto] md:items-center md:gap-8">
      <div>
        <h2 className="m-0 text-[22px] font-bold leading-[1.15] tracking-[-0.03em] text-[var(--v4-ink)]">{title}</h2>
        <p className="m-0 mt-1 text-[16px] leading-[1.5] text-[var(--v4-ink-70)]">{text}</p>
      </div>
      {children && <div className="flex flex-wrap items-center gap-x-4 gap-y-3">{children}</div>}
    </div>
  );
}
