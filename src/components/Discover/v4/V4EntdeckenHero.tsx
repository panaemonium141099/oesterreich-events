'use client';

import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { V4EntdeckenTabs, type V4EntdeckenMode } from '@/components/Events/v4';
import { anton } from '@/lib/fonts-landing';

interface V4EntdeckenHeroProps {
  mode: V4EntdeckenMode;
  onModeChange: (next: V4EntdeckenMode) => void;
  /** Region und Tage der Liste (V4EntdeckenControls), im Smart-Modus leer. */
  children?: ReactNode;
}

/**
 * Kopf von /entdecken (2026-12, docs/design/seiten-2026-12/entdecken-1.jpg):
 * Markenfarbe, Titel in Plakatschrift, Umschalter Liste/Smart-Suche. Region
 * und Tagesleiste kommen als `children` aus dem Listen-Modus; sie sitzen im
 * selben Raster (`.lt-disc-head` in globals.css), damit die Region am Desktop
 * neben dem Titel und am Handy darunter steht.
 */
export function V4EntdeckenHero({ mode, onModeChange, children }: V4EntdeckenHeroProps) {
  const t = useTranslations('Discover');
  return (
    <section className="bg-[var(--v4-brand)] text-[#0a0a0c] pt-5 pb-3.5 md:pt-[34px] md:pb-[22px]">
      <div className="lt-disc-head max-w-[1180px] mx-auto px-5 md:px-14">
        <h1 className={`${anton.className} m-0 text-[64px] md:text-[104px] font-normal leading-none text-[#0a0a0c]`}>
          {t('title')}
        </h1>
        <div className="lt-disc-mode">
          <V4EntdeckenTabs current={mode} onChange={onModeChange}/>
        </div>
        {children}
      </div>
    </section>
  );
}
