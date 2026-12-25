'use client';

/**
 * Newsletter auf dem Schlussband in Markenfarbe (page.tsx): Titel und
 * Satz, darunter E-Mail, Region und Knopf, dann der Datenschutzhinweis
 * (DSGVO, bleibt). Logik wie der frühere NewsletterSignup: POST
 * /api/newsletter/subscribe, Double-Opt-in-Mail, Erfolg ersetzt das Formular.
 *
 * Wortwahl „einmal pro Woche" statt „freitags": der Versandplan des Timers
 * `lt-cron@newsletter-weekly` liegt auf dem Server, nicht im Repo, und ist
 * von hier nicht zu bestätigen.
 */

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { bundeslandDisplayName } from '@/lib/i18n/bundesland-names';

/** Regionen des Newsletters; 'oesterreich' heißt im Text t('regionAll'). */
export const NEWSLETTER_REGION_IDS = [
  'oesterreich', 'wien', 'niederoesterreich', 'oberoesterreich', 'steiermark',
  'salzburg', 'tirol', 'kaernten', 'vorarlberg', 'burgenland',
] as const;

const FIELD = 'h-12 min-w-0 rounded-[10px] border-0 bg-white px-3.5 text-[#0a0a0c] focus:outline-none focus-visible:ring-[3px] focus-visible:ring-[#0a0a0c]';

export function NewsletterRow() {
  const t = useTranslations('Landing.Newsletter');
  const locale = useLocale();
  const [email, setEmail] = useState('');
  const [region, setRegion] = useState<string>('oesterreich');
  const [state, setState] = useState<'idle' | 'loading' | 'done' | 'error'>('idle');
  const [message, setMessage] = useState('');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (state === 'loading') return;
    setState('loading');
    try {
      const res = await fetch('/api/newsletter/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, region }),
      });
      const data = (await res.json()) as { ok?: boolean; message?: string; error?: string };
      if (res.ok && data.ok) {
        setState('done');
        setMessage(data.message ?? t('doneFallback'));
      } else {
        setState('error');
        setMessage(data.error ?? t('errorFallback'));
      }
    } catch {
      setState('error');
      setMessage(t('networkError'));
    }
  }

  return (
    <section
      className="grid content-start gap-5"
      data-testid="newsletter-row"
    >
      <div>
        <h2 className="m-0 max-w-[13em] text-[30px] font-bold leading-[1.08] tracking-[-0.03em] text-[#0a0a0c] md:text-[38px]">{t('title')}</h2>
        <p className="m-0 mt-2.5 text-[16px] font-medium text-[#0a0a0c]">{t('text')}</p>
      </div>
      <div>
        {state === 'done' ? (
          <div className="rounded-[10px] bg-white px-4 py-3 text-[15px] font-semibold text-[#0a0a0c]" role="status">
            ✓ {message}
          </div>
        ) : (
          <form onSubmit={submit} className="flex flex-wrap gap-2 sm:flex-nowrap">
            <input
              type="email"
              required
              value={email}
              onChange={e => setEmail(e.target.value)}
              placeholder={t('emailPlaceholder')}
              aria-label={t('emailPlaceholder')}
              className={`${FIELD} flex-[1_1_100%] sm:flex-[1_1_160px] text-[16px] placeholder-[#5a5a60]`}
            />
            <select
              value={region}
              onChange={e => setRegion(e.target.value)}
              aria-label={t('regionAria')}
              className={`${FIELD} flex-[1_1_120px] text-[16px] sm:flex-[0_0_170px]`}
            >
              {NEWSLETTER_REGION_IDS.map(id => (
                <option key={id} value={id} className="bg-white text-[#0a0a0c]">{id === 'oesterreich' ? t('regionAll') : bundeslandDisplayName(id, locale)}</option>
              ))}
            </select>
            <button
              type="submit"
              disabled={state === 'loading' || !email}
              data-track="newsletter_subscribe"
              className="press-haptic h-12 whitespace-nowrap rounded-[10px] bg-[#0a0a0c] px-5 text-[15.5px] font-semibold text-white disabled:cursor-not-allowed"
            >
              {state === 'loading' ? t('submitting') : t('submit')}
            </button>
          </form>
        )}
        {state === 'error' && <p className="mb-0 mt-2.5 text-[15px] font-semibold text-[#0a0a0c]">{message}</p>}
        <p className="mb-0 mt-3 max-w-[52em] text-[13px] leading-normal text-[#0a0a0c]" data-testid="newsletter-privacy">
          {t('privacyNote')}{' '}
          <a href="/datenschutz" className="underline underline-offset-2">{t('privacyLink')}</a>.
        </p>
      </div>
    </section>
  );
}
