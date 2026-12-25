'use client';

import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { BTN_SQUARE } from './action-styles';

/** Teilen: Teilen-Dialog des Geräts, sonst landet der Link in der Zwischenablage. */
export function V4ShareButton() {
  const t = useTranslations('EventDetail');
  async function share() {
    const url = window.location.origin + window.location.pathname;
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: document.title, url });
      } catch { /* abgebrochen */ }
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      toast.success(t('linkCopied'));
    } catch {
      toast.error(t('linkCopyError'));
    }
  }
  return (
    <button type="button" onClick={share} aria-label={t('share')} data-track="event_share" className={'inline-flex ' + BTN_SQUARE}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 15V3M7.500 7.500 12 3l4.500 4.500M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/></svg>
    </button>
  );
}
