'use client';

/**
 * Inhalt der Event-Seite: „Worum geht's?" links, „Wo?" rechts mit kleinem
 * Kartenausschnitt, darunter Erinnerung, Anzeige und ähnliche Events. Lange
 * Texte sind gekürzt, stehen aber ganz im HTML.
 */

import { Fragment, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { EventLocationMap } from './EventLocationMap';
import { sourceLabelOf, type ListedSource } from '@/lib/events/also-listed-sources';

interface V4EventDetailContentProps {
  description: string | null;
  /** Primäre Kategorie der Veranstaltung. Stand bisher in keiner Zeile der
   *  Detailseite, obwohl sie bei jedem Event gepflegt ist und bei Inseraten
   *  vom Veranstalter selbst gewählt wurde. Läuft als erster Chip vor den
   *  Tags mit. */
  category?: string | null;
  tags?: string[] | null;
  /** Veranstaltungsort und Anschrift. Der Hero zeigt nur "Venue · Bundesland";
   *  die Strasse fehlte damit auf der ganzen Seite, obwohl sie in der Zeile
   *  steht — für die Entscheidung "fahre ich hin?" ist sie die wichtigste
   *  Angabe nach dem Termin. */
  locationName?: string | null;
  address?: string | null;
  /** Veranstalter laut Zeile. Wird nur gezeigt, wenn er nicht ohnehin schon
   *  als Quelle unter dem Text steht — sonst stünde derselbe Name zweimal. */
  organizer?: string | null;
  /** Position für den Kartenausschnitt, nur wenn sie belegt ist. */
  position?: { lat: number; lng: number } | null;
  mapsUrl?: string;
  /** Position vorhanden, aber nur ungefähr: Hinweis statt Karte. */
  locationApprox?: boolean;
  /** Erinnerungsstreifen unter den beiden Spalten. */
  reminder?: ReactNode;
  hasSimilar?: boolean;
  similarChildren?: ReactNode;
  /** Scraper provider name (e.g. "burgenland.info") — required by law as
   *  attribution. Renders as plain text if sourceUrl is missing. */
  sourceName?: string | null;
  /** Public-facing URL of the original event page. Some scrapers (e.g.
   *  Feratel-Deskline via the TOSC5 API) have no human-visitable URL —
   *  in that case the source block falls back to the name-only line. */
  sourceUrl?: string | null;
  /** Quellen der Dubletten („Auch gelistet bei"), schon entdoppelt und ohne
   *  die Primary-Quelle (buildAlsoListedSources). Der Dedup übernimmt deren
   *  Beschreibung, Bild, Preise usw. in diese Zeile; ohne die Nennung
   *  stünden fremde Inhalte unter der Attribution des Primarys. */
  alsoListedSources?: ListedSource[];
  /** Fläche nach der Quellenangabe, vor den ähnlichen Events (Anzeige). */
  belowContent?: ReactNode;
}

function SourceLink({ label, url }: ListedSource) {
  if (!url) return <span className="text-[var(--v4-ink-70)]">{label}</span>;
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer nofollow"
      className="text-[var(--v4-ink-70)] hover:text-[var(--v4-ink)] underline decoration-[var(--v4-hairline-3)] underline-offset-2 inline-flex items-center gap-1"
    >
      {label}
      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>
        <polyline points="15 3 21 3 21 9"/>
        <line x1="10" y1="14" x2="21" y2="3"/>
      </svg>
    </a>
  );
}

/**
 * Webadressen im Beschreibungstext anklickbar machen (Anmeldeseiten der
 * Veranstalter stehen bei Feratel nur dort). Satzzeichen am Ende gehören
 * zum Satz, nicht zur Adresse.
 */
function withLinks(text: string): ReactNode[] {
  return text.split(/(https?:\/\/[^\s<>"]+)/).map((part, i) => {
    if (i % 2 === 0) return part;
    const url = part.replace(/[.,;:!?)\]]+$/, '');
    return (
      <Fragment key={i}>
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer nofollow ugc"
          className="text-[var(--v4-ink)] underline decoration-[var(--v4-hairline-3)] underline-offset-2 [overflow-wrap:anywhere]"
        >
          {url}
        </a>
        {part.slice(url.length)}
      </Fragment>
    );
  });
}

export function V4EventDetailContent({
  description, category, tags, locationName, address, organizer, position, mapsUrl, locationApprox, reminder,
  hasSimilar, similarChildren, sourceName, sourceUrl, alsoListedSources, belowContent,
}: V4EventDetailContentProps) {
  const t = useTranslations('EventDetail');
  const [open, setOpen] = useState(false);
  const isLong = !!description && (description.length > 420 || description.split('\n').length > 8);
  // Kategorie zuerst, danach die Tags — ohne Dublette, falls die Kategorie
  // zufällig auch als Tag gepflegt ist.
  const chips = [...new Set([category, ...(tags ?? [])].filter((c): c is string => Boolean(c)))];

  const venueLine = locationName?.trim() || null;
  // Die Anschrift nur zeigen, wenn sie mehr sagt als der Venue-Name.
  const addressLine =
    address?.trim() && address.trim() !== venueLine ? address.trim() : null;
  const showVenue = Boolean(venueLine || addressLine);

  const organizerLine =
    organizer?.trim() && organizer.trim() !== sourceName?.trim()
      ? organizer.trim()
      : null;
  const sourceLabel = sourceLabelOf({ name: sourceName ?? null, url: sourceUrl ?? null });
  const alsoListed = alsoListedSources ?? [];
  const showSource = Boolean(sourceLabel) || alsoListed.length > 0;

  const heading = 'm-0 text-[25px] font-bold leading-[1.1] tracking-[-0.03em] text-[var(--v4-ink)] md:text-[28px]';
  const small = 'm-0 text-[14px] leading-[1.5] text-[var(--v4-ink-50)]';
  const hasAbout = Boolean(description) || chips.length > 0 || showSource;

  return (
    <div>
      <div className={'mt-10 grid gap-10 md:mt-[60px] ' + (hasAbout && showVenue ? 'md:grid-cols-[1.15fr_1fr] md:gap-16' : '')}>
        {hasAbout && (
          <section className="min-w-0 max-w-[700px]">
            {description && (
              <>
                <h2 className={heading}>{t('aboutHeading')}</h2>
                {/* whitespace-pre-line: Beschreibungen tragen ihre Absätze als
                    Zeilenumbrüche, Leerzeichen-Ketten werden zusammengefasst. */}
                <p className={'m-0 mt-3.5 whitespace-pre-line text-[17px] leading-[1.6] text-[#d6d6da] [overflow-wrap:break-word] ' + (isLong && !open ? 'line-clamp-[8]' : '')} style={{ textWrap: 'pretty' }}>
                  {withLinks(description)}
                </p>
                {isLong && (
                  <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="press-haptic mt-2 py-1 text-[16px] font-semibold text-[var(--v4-brand-soft)] hover:text-white">
                    {open ? t('readLess') : t('readMore')}
                  </button>
                )}
              </>
            )}

            {chips.length > 0 && (
              <div className="mt-5 flex flex-wrap gap-2">
                {chips.map((chip) => (
                  <span key={chip} className="rounded-[8px] bg-[var(--v4-surface-elevated)] px-2.5 py-1 text-[13.5px] text-[var(--v4-ink-70)]">{chip}</span>
                ))}
              </div>
            )}

            {showSource && (
              <div className="mt-[22px] grid gap-1">
                {sourceLabel && (
                  <p className={small}>
                    {t('sourceLabel')}{' '}
                    <SourceLink label={sourceLabel} url={sourceUrl ?? null} />
                  </p>
                )}
                {alsoListed.length > 0 && (
                  <p className={small}>
                    {t('alsoListedLabel')}{' '}
                    {alsoListed.map((s, n) => (
                      <span key={s.label}>
                        {n > 0 && ', '}
                        <SourceLink label={s.label} url={s.url} />
                      </span>
                    ))}
                  </p>
                )}
              </div>
            )}
          </section>
        )}

        {showVenue && (
          <section className="min-w-0">
            <h2 className={heading}>{t('venueHeading')}</h2>
            <p className="m-0 mt-3.5 text-[17px] leading-[1.6] text-[#d6d6da]">
              {venueLine && <b className="font-semibold text-[var(--v4-ink)]">{venueLine}</b>}
              {venueLine && addressLine && <br />}
              {addressLine}
            </p>
            {organizerLine && <p className={small + ' mt-1.5'}>{t('organizerLabel')} <span className="text-[var(--v4-ink-70)]">{organizerLine}</span></p>}
            {locationApprox && <p className={small + ' mt-2'}>{t('locationApprox')}. {t('locationApproxHint')}</p>}
            {position && <EventLocationMap lat={position.lat} lng={position.lng} mapsUrl={mapsUrl}/>}
          </section>
        )}
      </div>

      {reminder}

      {belowContent}

      {hasSimilar && (
        <section id="similar-events" className="mt-10">
          <h2 className={heading + ' mb-4'}>{t('similarEvents')}</h2>
          {similarChildren}
        </section>
      )}
    </div>
  );
}
