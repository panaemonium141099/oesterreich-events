/**
 * Bühne der Startseite (2026-12, Entwurf A „Silhouette", siehe
 * docs/design/landing-silhouette/): Markenfarbe, Slogan als Plakatschrift und
 * davor ein freigestelltes Wahrzeichen (`landmarkOfDay`, täglich ein anderes).
 * Datum, Wetter und Event-Zahl darüber, Suche und Tages-Links auf dem dunklen
 * Fuß des Bildes. Statisches HTML bis auf DateLine, Suche und DayLinks.
 *
 * Maße in globals.css (`.lt-hero`): Schriftgröße aus der Zeichenzahl, damit
 * jeder Titel (de, en, lasstreffen.de) die Breite füllt und nie überläuft.
 */

import Image from 'next/image';
import { useTranslations } from 'next-intl';
import type { CSSProperties } from 'react';
import { V4SearchInput } from '@/components/Layout/v4/V4SearchInput';
import { anton } from '@/lib/fonts-landing';
import { landmarkOfDay, posterLines } from '@/lib/landing/landmark';
import { DateLine } from './DateLine';
import { DayLinks } from './DayLinks';

export function Masthead({ today, countryTotal }: { today: string; countryTotal: number | null }) {
  const t = useTranslations('Landing.Masthead');
  const title = t('title');
  const lines = posterLines(title);
  const landmark = landmarkOfDay(today);
  const vars = {
    '--chars': title.length,
    '--line-chars': Math.max(...lines.map(l => l.length)),
    '--focus-x': `${landmark.focusX}%`,
  } as CSSProperties;

  return (
    <header className="lt-hero" style={vars} data-testid="masthead">
      <div className="lt-hero-date">
        <DateLine today={today} countryTotal={countryTotal}/>
      </div>
      <h1 className={`lt-hero-title ${anton.className}`}>
        {lines.map((line, i) => (
          <span key={line}>{i > 0 ? ' ' : ''}{line}</span>
        ))}
      </h1>
      <div className="lt-hero-scene" data-landmark={landmark.slug}>
        <Image
          src={landmark.src}
          alt=""
          width={1280}
          height={560}
          sizes="(max-width: 767px) 170vw, 100vw"
          preload
          fetchPriority="high"
        />
      </div>
      <div className="lt-hero-foot">
        <V4SearchInput variant="hero"/>
        <DayLinks today={today}/>
      </div>
      <p className="lt-hero-credit">
        {t('photo')}{' '}
        <a href={landmark.sourceUrl} target="_blank" rel="noopener noreferrer nofollow">{landmark.creator}</a>,{' '}
        <a href={landmark.licenseUrl} target="_blank" rel="noopener noreferrer nofollow">{landmark.license}</a>, {t('photoEdited')}
      </p>
    </header>
  );
}
