'use client';

/**
 * V4EventDetail — top-level v4 event detail composition.
 *
 * Client component (Phase 5): owns planSheetOpen state to mount the
 * V4PlanWizard sheet overlay when the user clicks any "Abend planen"
 * or "Plan öffnen" CTA. The wizard is prefilled with the current event.
 *
 * Caller (the route page.tsx) provides a pre-derived V4EventState
 * plus optional ticket fields. Layout is two-col on desktop, single
 * column on mobile with the sticky bar fixed at bottom.
 *
 * Personal overlay (saved / artist-match / lineup-match badges + the
 * matched artist name on V4TicketBox) is loaded client-side from
 * /api/events/[id]/personal-context after hydration. Calling cookies()
 * during the static prerender pass of the ISR-cached event detail page
 * would throw "Page changed from static to dynamic at runtime" — see
 * the route handler at src/app/api/events/[id]/personal-context/route.ts.
 */

import { useEffect, useState } from 'react';
import { useLocale } from 'next-intl';
import type { Event } from '@/types/events';
import type { DeriveCtx, V4EventState } from '@/lib/v4/derive-event-state';
import { resolveSourceAttribution } from '@/lib/source-attribution-overrides';
import { buildAlsoListedSources, type DuplicateSourceRow } from '@/lib/events/also-listed-sources';
import { deriveEventState, isFreeAdmission } from '@/lib/v4/derive-event-state';
import { isLocationApproximate, isLocationTrusted } from '@/lib/utils/location-trust';
import { V4EventDetailHero } from './V4EventDetailHero';
import { V4EventDetailContent } from './V4EventDetailContent';
import { V4SideBox } from './V4SideBox';
import { V4NotifyBox } from './V4NotifyBox';
import { V4MobileStickyBar } from './V4MobileStickyBar';
import { V4PlanWizard } from '@/components/Plans/v4';
import { resolvePrimaryEventImage } from '@/lib/event-images';
import { bundeslandDisplayName, placeDisplayName } from '@/lib/i18n/bundesland-names';
import { DE_LOCALE } from '@/lib/site/intl';

/** Ab dieser Breite trägt das Bild der Quelle das Quadrat im Kopf (330 px). */
const MIN_HERO_IMAGE_WIDTH = 200;

interface V4EventDetailProps {
  event: Event;
  state: V4EventState;
  provider?: string;
  priceFrom?: string;
  priceAtDoor?: string;
  artistName?: string;
  /** Pre-rendered similar-events grid; mounted under #similar-events anchor. */
  similar?: React.ReactNode;
  /** Quellen-Zeilen der Dubletten dieses Events (getDuplicateSources). */
  duplicateSources?: DuplicateSourceRow[];
  /** Fläche am Ende der Inhaltsspalte, nach der Quellenangabe (Anzeige der
   *  Vollseite). Die Modal-Route übergibt nichts. */
  belowContent?: React.ReactNode;
}

interface PersonalContextResponse {
  signedIn: boolean;
  saved?: boolean;
  artistMatch?: boolean;
  lineupMatch?: boolean;
  matchedArtistName?: string;
}

export function V4EventDetail({
  event, state: initialState,
  provider, priceFrom, priceAtDoor, artistName: initialArtistName,
  similar, duplicateSources, belowContent,
}: V4EventDetailProps) {
  const locale = useLocale();
  const ticketUrl = event.ticket_url ?? undefined;
  const priceLabel = event.price_min != null && event.price_min > 0
    ? `${event.price_min.toLocaleString(locale === 'de' ? DE_LOCALE : 'en-GB', { minimumFractionDigits: Number.isInteger(event.price_min) ? 0 : 2, maximumFractionDigits: 2 })} €`
    : priceFrom;
  const municipality = event.location_resolution?.gemeinde?.name;
  const city = municipality ? placeDisplayName(municipality, locale) : event.bundesland ? bundeslandDisplayName(event.bundesland, locale) : null;
  // Gate the Route affordance: only emit a Maps URL when the coordinates are
  // trustworthy (specific address OR venue-level geocoding confidence). For the
  // ~30% of events that sit on a town/gemeinde-center fallback coord, we pass
  // `locationApprox=true` instead so the venue section says "Ortsangabe
  // ungefähr" — never a routing link that would send users into the void.
  const coordsTrusted = isLocationTrusted(event);
  const coordsApproximate = isLocationApproximate(event);
  const mapsUrl = coordsTrusted
    ? `https://www.google.com/maps/dir/?api=1&destination=${event.latitude},${event.longitude}`
    : undefined;
  const [planSheetOpen, setPlanSheetOpen] = useState(false);
  const [state, setState] = useState<V4EventState>(initialState);
  const [artistName, setArtistName] = useState<string | undefined>(initialArtistName);

  // Personal overlay: the server-rendered HTML reflects the anon view
  // (no badges, no matched artist) so the page stays ISR-cacheable.
  // After hydration we fetch the authed context and re-derive state.
  useEffect(() => {
    let cancelled = false;
    fetch(`/api/events/${event.id}/personal-context`, { credentials: 'include' })
      .then(r => r.ok ? r.json() as Promise<PersonalContextResponse> : null)
      .then(ctx => {
        if (cancelled || !ctx || !ctx.signedIn) return;
        const derivedCtx: DeriveCtx = {
          savedEventIds: ctx.saved ? new Set([event.id]) : new Set(),
          followedArtistIds: new Set(),
          artistMatchEventIds: ctx.artistMatch ? new Set([event.id]) : new Set(),
          lineupMatchEventIds: ctx.lineupMatch ? new Set([event.id]) : new Set(),
        };
        setState(deriveEventState(event, derivedCtx));
        if (ctx.matchedArtistName) setArtistName(ctx.matchedArtistName);
      })
      .catch(() => { /* swallow — anon state is the safe fallback */ });
    return () => { cancelled = true; };
  }, [event]);

  // Regionale Quellen-Overrides (z. B. Oetztal Tourismus statt feratel-deskline)
  const sourceAttribution = resolveSourceAttribution(event);
  // Dubletten-Quellen: der Dedup hat ihre Inhalte in diese Zeile übernommen.
  const alsoListedSources = buildAlsoListedSources(sourceAttribution, duplicateSources ?? []);
  // Das Bild der Quelle, sobald es für das Quadrat reicht (Eventim liefert
  // 222 px); nur kleinere weichen dem Kategoriebild. Das Bild für Google
  // (JSON-LD) verlangt weiter 600 px.
  const heroImage = resolvePrimaryEventImage({
    imageUrl: event.image_url,
    imageWidth: event.image_width != null && event.image_width >= MIN_HERO_IMAGE_WIDTH ? null : event.image_width,
    sourceId: event.source_id,
    category: event.category,
    title: event.title,
    bundesland: event.bundesland,
  });
  // Bildnachweis nur am Bild der Quelle, nie am eigenen Kategoriebild.
  const showsSourceImage = (event.images?.length ?? 0) > 1 || heroImage === event.image_url?.trim();
  const heroImageCredit = showsSourceImage && event.image_credit
    ? { credit: event.image_credit, sourceUrl: event.source_url ?? sourceAttribution.url }
    : null;

  return (
    <div className="bg-[var(--v4-surface)] min-h-screen">
      <V4EventDetailHero
        title={event.title}
        startDate={event.start_date}
        endDate={event.end_date}
        locationName={event.location_name}
        city={city}
        imageUrl={heroImage}
        images={event.images}
        imageCredit={heroImageCredit}
      />

      <div className="mx-auto max-w-[1180px] px-5 pb-6 md:px-14">
        {/* Rechts ragt das Bild des Kopfes herein. */}
        <div className="md:min-h-[84px] md:pr-[316px] lg:pr-[386px]">
          <V4SideBox
            eventId={event.id}
            state={state}
            provider={provider}
            priceFrom={priceLabel}
            ticketUrl={ticketUrl}
            priceAtDoor={priceAtDoor}
            artistName={artistName}
            mapsUrl={mapsUrl}
            onPlanClick={() => setPlanSheetOpen(true)}
            priceText={event.price_text}
            priceMin={event.price_min}
            priceMax={event.price_max}
            priceTier={event.price_tier}
            bookedOut={isFreeAdmission(event)}
          />
        </div>

        <V4EventDetailContent
          description={event.description}
          category={event.category}
          tags={event.tags}
          locationName={event.location_name}
          address={event.address}
          organizer={event.organizer}
          position={coordsTrusted ? { lat: event.latitude!, lng: event.longitude! } : null}
          mapsUrl={mapsUrl}
          locationApprox={coordsApproximate}
          // Erinnerung ohne Konto für anonyme Besucher, Merken für
          // eingeloggte: offen auf der Seite, nicht nur im Dialog hinter
          // „Merken".
          reminder={<V4NotifyBox eventId={event.id} startDate={event.start_date} endDate={event.end_date} />}
          hasSimilar={Boolean(similar)}
          similarChildren={similar}
          sourceName={sourceAttribution.name}
          sourceUrl={sourceAttribution.url}
          alsoListedSources={alsoListedSources}
          belowContent={belowContent}
        />
      </div>

      <V4MobileStickyBar
        state={state}
        eventId={event.id}
        provider={provider}
        priceFrom={priceLabel}
        ticketUrl={ticketUrl}
        priceAtDoor={priceAtDoor}
        onPlanClick={() => setPlanSheetOpen(true)}
        bookedOut={isFreeAdmission(event)}
      />

      {planSheetOpen && (
        <V4PlanWizard
          mode="sheet"
          initialEvent={event}
          onClose={() => setPlanSheetOpen(false)}
        />
      )}
    </div>
  );
}
