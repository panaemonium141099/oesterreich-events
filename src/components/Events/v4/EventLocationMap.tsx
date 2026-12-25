/**
 * Kleiner heller Kartenausschnitt zum Veranstaltungsort: Mapbox-Static-Bild,
 * erst beim Scrollen geladen (pro Abruf bepreist). Ohne Token nichts. Logo
 * bleibt im Bild, die Textzeile ist Pflicht (Mapbox Attribution Guide).
 */

import { useTranslations } from 'next-intl';
import { MAPBOX_ATTRIBUTION_LINKS, MAP_STYLE_LIGHT, mapStaticImage } from '@/lib/v4/map-static-url';

const SIZE = { width: 480, height: 250 } as const;

export function EventLocationMap({ lat, lng, mapsUrl, token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN }: {
  lat: number;
  lng: number;
  /** Route in Google Maps, nur mit belegter Position. */
  mapsUrl?: string;
  token?: string | null;
}) {
  const t = useTranslations('EventDetail');
  const image = mapStaticImage([{ lat, lng }], { token, ...SIZE, pinColor: 'c8553d', style: MAP_STYLE_LIGHT, camera: { lat, lng, zoom: 14.6 } });
  if (!image) return null;
  // eslint-disable-next-line @next/next/no-img-element
  const img = <img src={image.src} srcSet={image.srcSet} alt={t('mapAlt')} width={SIZE.width} height={SIZE.height} loading="lazy" decoding="async" className="block aspect-[480/250] w-full rounded-[14px] bg-[#e9ecdf] object-cover"/>;
  return (
    <div className="mt-4 max-w-[560px]">
      {mapsUrl ? <a href={mapsUrl} target="_blank" rel="noopener noreferrer" data-track="route_opened" aria-label={t('openRoute')} className="press-haptic block">{img}</a> : img}
      <p className="m-0 mt-1.5 text-[12px] text-[var(--v4-ink-50)]">
        © <a href={MAPBOX_ATTRIBUTION_LINKS.mapbox} target="_blank" rel="noopener noreferrer" className="hover:underline">Mapbox</a>{' '}
        © <a href={MAPBOX_ATTRIBUTION_LINKS.osm} target="_blank" rel="noopener noreferrer" className="hover:underline">OpenStreetMap</a>
      </p>
    </div>
  );
}
