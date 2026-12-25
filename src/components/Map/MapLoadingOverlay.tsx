'use client';

import { useTranslations } from 'next-intl';

/** Hinweis auf der Karte, solange noch keine Events da sind. Die Karte bleibt bedienbar. */
export function MapLoadingOverlay({ loading }: { loading: boolean }) {
  const t = useTranslations('MapPage');
  if (!loading) return null;
  return (
    <p role="status" className="pointer-events-none absolute bottom-10 left-1/2 z-20 m-0 -translate-x-1/2 whitespace-nowrap rounded-[11px] bg-white px-4 py-2.5 text-[15px] font-semibold text-[#0a0a0c] shadow-[0_2px_10px_rgba(0,0,0,0.25)]">
      {t('loadingEvents')}
    </p>
  );
}
