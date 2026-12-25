'use client';

/**
 * V4SaveButton: Knopf „Merken / Gemerkt" der Event-Detailseite.
 *
 * Behaviour:
 *   - Mount: optimistic GET against saved_events to set initial state
 *   - Click while signed-out: redirect to /auth/login?next=<current-path>
 *   - Click while signed-in: optimistic toggle + insert/delete in saved_events
 *   - Success: small pulse + label flips Merken ↔ Gemerkt
 *   - Failure: revert state, sonner toast
 *
 * Gemerkt: gefülltes Lesezeichen in der Markenfarbe.
 */

import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { usePathname } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/lib/supabase/auth-context';
import { toast } from 'sonner';
import { trackEvent } from '@/lib/analytics';
import { V4AnonSaveDialog } from './V4AnonSaveDialog';
import { BTN_OUTLINE, BTN_PRIMARY, BTN_SQUARE } from './action-styles';

interface V4SaveButtonProps {
  eventId: string;
  /** `icon`: Quadrat in der Handlungszeile. `outline`/`primary`: mit Beschriftung. */
  variant?: 'icon' | 'outline' | 'primary';
}

export function V4SaveButton({ eventId, variant = 'icon' }: V4SaveButtonProps) {
  const t = useTranslations('EventDetail');
  const { user } = useAuth();
  const pathname = usePathname();
  const supabase = createClient();

  const [saved, setSaved] = useState(false);
  const [loading, setLoading] = useState(false);
  const [pulse, setPulse] = useState(false); // brief visual flash after a successful save
  const [anonDialog, setAnonDialog] = useState(false);

  // Hydrate initial state from DB once we know the user.
  useEffect(() => {
    if (!user) {
      setSaved(false);
      return;
    }
    let alive = true;
    supabase
      .from('saved_events')
      .select('id')
      .eq('user_id', user.id)
      .eq('event_id', eventId)
      .maybeSingle()
      .then(({ data }: { data: unknown }) => { if (alive) setSaved(!!data); });
    return () => { alive = false; };
  }, [user, eventId, supabase]);

  const handleClick = useCallback(async () => {
    if (loading) return;
    if (!user) {
      // Kein stiller Login-Redirect mehr (fühlte sich an wie „nichts
      // passiert") — Dialog bietet Login ODER E-Mail-Erinnerung ohne Konto.
      setAnonDialog(true);
      return;
    }

    // Optimistic flip so the user sees instant feedback.
    const wasSaved = saved;
    setSaved(!wasSaved);
    setLoading(true);

    try {
      // WICHTIG: supabase-js WIRFT NICHT. Ein fehlgeschlagener Schreibvorgang
      // kommt als { error } zurueck, nicht als Exception. Beide Zweige hier
      // haben den Rueckgabewert frueher ignoriert und in JEDEM Fall
      // toast.success gezeigt — der Button meldete "Gemerkt", waehrend die
      // Zeile nie entstand. Genau so blieb saved_events ab dem 08.07.2026
      // leer, obwohl weiter geklickt wurde: der catch-Block konnte gar nicht
      // greifen. Auf Prod reproduziert — ohne gueltige Session antwortet der
      // INSERT mit "new row violates row-level security policy".
      if (wasSaved) {
        const { error } = await supabase
          .from('saved_events')
          .delete()
          .eq('user_id', user.id)
          .eq('event_id', eventId);
        if (error) throw error;
        trackEvent('event_unsave', { id: eventId });
        toast.success(t('toastUnsaved'));
      } else {
        const { error } = await supabase
          .from('saved_events')
          .insert({ user_id: user.id, event_id: eventId });
        if (error) throw error;
        // Erst nach bestaetigtem Schreibvorgang tracken — sonst zaehlt die
        // Auswertung Versuche als Erfolge.
        trackEvent('event_save', { id: eventId });
        toast.success(t('toastSaved'));
        // Pulse animation only on the positive action.
        setPulse(true);
        setTimeout(() => setPulse(false), 600);
      }
    } catch (err) {
      // Revert optimistic state.
      setSaved(wasSaved);
      toast.error(t('toastSaveError'));
      console.error('[V4SaveButton] toggle failed', err);
    } finally {
      setLoading(false);
    }
  }, [user, saved, loading, supabase, eventId, t]);

  const className = [
    'inline-flex',
    variant === 'primary' ? BTN_PRIMARY : variant === 'outline' ? BTN_OUTLINE : BTN_SQUARE,
    saved && variant !== 'primary' ? '!border-[var(--v4-brand)] !text-[var(--v4-brand-soft)]' : '',
    loading ? 'opacity-60 pointer-events-none' : '',
    pulse ? 'scale-[1.06]' : '',
  ].filter(Boolean).join(' ');

  return (
    <>
    {anonDialog && (
      <V4AnonSaveDialog
        eventId={eventId}
        nextPath={pathname ?? '/'}
        onClose={() => setAnonDialog(false)}
      />
    )}
    <button
      type="button"
      onClick={handleClick}
      aria-pressed={saved}
      aria-label={saved ? t('unsaveAria') : t('saveAria')}
      className={className}
    >
      <svg
        width="20" height="20" viewBox="0 0 24 24"
        fill={saved ? 'currentColor' : 'none'}
        stroke="currentColor" strokeWidth="1.8"
        strokeLinecap="round" strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
      </svg>
      {variant !== 'icon' && (saved ? t('savedLabel') : t('save'))}
    </button>
    </>
  );
}
