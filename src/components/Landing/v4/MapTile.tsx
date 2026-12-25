/**
 * Karten-Band: Mapbox-Static-Bild mit den Pins der heutigen Events (kein
 * mapbox-gl, kein next/image), darunter die Attributionszeile. `<picture>`
 * lädt je Bildschirm genau ein Bild: ein breites für den Desktop, ein
 * kompaktes mit ganzem Land fürs Handy. Beide erst beim Scrollen
 * (`loading="lazy"`), Mapbox Static ist pro Anfrage bepreist.
 *
 * Das Mapbox-Logo bleibt im Bild; weil die Bild-URL `attribution=false`
 * setzt, ist die Textzeile „© Mapbox © OpenStreetMap · Karte verbessern"
 * mit Links Pflicht (Mapbox Attribution Guide). Ohne Token liefert
 * `mapStaticImage` null: dann bleibt die dunkle Fläche mit demselben Knopf,
 * ohne Attribution (keine Mapbox-Daten im Bild). Bildfehler: das `<img>` hat
 * `alt=""`, Browser zeichnen ein kaputtes Bild mit leerem alt nicht.
 */

import { useTranslations } from 'next-intl';
import { Link as LocaleLink } from '@/i18n/navigation';
import { MAPBOX_ATTRIBUTION_LINKS, landingMapCamera, mapStaticImage, type MapPin } from '@/lib/v4/map-static-url';

/** Logische Bildgrößen: Band ab 640 px, darunter das kompakte Bild. Die Kachel hat dasselbe Seitenverhältnis, nichts wird beschnitten. */
export const MAP_WIDE = { width: 1280, height: 480 } as const;
export const MAP_COMPACT = { width: 400, height: 360 } as const;
/** Farbe der Pins: die Markenfarbe (--v4-brand). */
export const MAP_PIN_COLOR = 'c8553d';

const ATTRIBUTION_LINK = 'hover:underline underline-offset-2';

export function MapTile({
  pins,
  token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN,
  className,
}: {
  pins: MapPin[];
  token?: string | null;
  className?: string;
}) {
  const t = useTranslations('Landing.Map');
  const wide = mapStaticImage(pins, { token, ...MAP_WIDE, pinColor: MAP_PIN_COLOR, camera: landingMapCamera('wide') });
  const compact = mapStaticImage(pins, { token, ...MAP_COMPACT, pinColor: MAP_PIN_COLOR, camera: landingMapCamera('compact') });

  return (
    <section className={className} data-testid="map-tile">
      <LocaleLink
        href="/map"
        className="press-haptic group relative block aspect-[400/360] overflow-hidden rounded-[16px] bg-[#1d1d20] sm:aspect-[1280/480]"
        data-track="landing_map_open"
      >
        {wide && compact && (
          <picture>
            <source media="(max-width: 639px)" srcSet={compact.srcSet}/>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={wide.src}
              srcSet={wide.srcSet}
              alt=""
              width={MAP_WIDE.width}
              height={MAP_WIDE.height}
              loading="lazy"
              decoding="async"
              className="absolute inset-0 h-full w-full object-cover"
              data-testid="map-tile-image"
            />
          </picture>
        )}
        {/* Abdunkelung hinter dem Text; die Maske spart das Mapbox-Logo links
            unten aus, es muss sichtbar bleiben (Mapbox Attribution Guide). */}
        <div
          className="absolute inset-0 bg-[linear-gradient(0deg,rgba(10,10,12,0.94)_30%,transparent_66%)] [mask-image:radial-gradient(130px_34px_at_52px_calc(100%-14px),transparent_55%,#000)] xl:[mask-image:radial-gradient(170px_44px_at_66px_calc(100%-18px),transparent_55%,#000)] sm:bg-[linear-gradient(90deg,rgba(10,10,12,0.94)_12%,transparent_42%)]"
          aria-hidden="true"
        />
        {/* bottom-9: darunter steht das Mapbox-Logo, es muss frei bleiben. */}
        <div className="absolute inset-x-5 bottom-9 md:inset-x-8 xl:inset-x-14 xl:bottom-16">
          <h2 className="m-0 text-[28px] font-bold leading-[1.08] tracking-[-0.03em] text-[var(--v4-ink)] md:text-[32px] xl:text-[50px]">{t('title')}</h2>
          <p className="m-0 mt-1.5 max-w-[20em] text-[15.5px] text-[var(--v4-ink-70)]">{t('subtitle')}</p>
          <b className="mt-4 inline-block rounded-[11px] bg-[var(--v4-brand)] px-5 py-3 text-[15.5px] font-bold text-[#0a0a0c] transition-colors group-hover:bg-[var(--v4-brand-soft)]">
            {t('open')}
          </b>
        </div>
      </LocaleLink>

      {wide && (
        <p className="m-0 px-1 pt-1.5 text-[12px] leading-tight text-[var(--v4-ink-50)]" data-testid="map-attribution">
          ©{' '}
          <a href={MAPBOX_ATTRIBUTION_LINKS.mapbox} target="_blank" rel="noopener noreferrer" className={ATTRIBUTION_LINK}>
            Mapbox
          </a>
          {' '}©{' '}
          <a href={MAPBOX_ATTRIBUTION_LINKS.osm} target="_blank" rel="noopener noreferrer" className={ATTRIBUTION_LINK}>
            OpenStreetMap
          </a>
          <span aria-hidden="true"> · </span>
          <a href={MAPBOX_ATTRIBUTION_LINKS.improve} target="_blank" rel="noopener noreferrer" className={ATTRIBUTION_LINK}>
            {t('improve')}
          </a>
        </p>
      )}
    </section>
  );
}
