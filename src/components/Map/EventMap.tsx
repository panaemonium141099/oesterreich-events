'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import mapboxgl from 'mapbox-gl';
import 'mapbox-gl/dist/mapbox-gl.css';
import type { Event } from '@/types/events';
import type { Bundesland } from '@/lib/bundeslaender';
import { getEventImage, getCategoryFallbackImage } from '@/lib/categoryImages';
import { formatDateCompact, formatTime } from '@/lib/utils/date';
import { EVENT_TZ } from '@/lib/utils/event-time';
import { decodeEntities } from '@/lib/utils/decode-entities';
import { maskPolygons, type MapArea } from '@/lib/map/area';
import { markerStages, type MarkerSpot } from '@/lib/map/marker-stage';
import { DE_LOCALE } from '@/lib/site/intl';
import { buildEventUrlV2 } from '@/lib/utils/slugify';
import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/lib/supabase/auth-context';
import { useSavedEvents } from '@/lib/saved-events-context';
import { locationOutputs, locationGatingEnabled } from '@/lib/location/gating';
import { approxClusterAction, sortApproxEvents } from '@/lib/v4/approx-list';
import { ApproxEventsList } from './ApproxEventsList';

interface PlannedEventMarker {
  id: string;
  name: string;
  event_date: string | null;
  location_name: string | null;
  location_lat: number;
  location_lng: number;
  is_own: boolean;
  creator_name: string;
}

mapboxgl.accessToken = process.env.NEXT_PUBLIC_MAPBOX_TOKEN || '';

/** Escape HTML special characters to prevent XSS in popup innerHTML */
function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface MapView {
  /** West, Süd, Ost, Nord. */
  bbox: [number, number, number, number];
  zoom: number;
}

const MAP_STYLE = 'mapbox://styles/mapbox/outdoors-v12';
const BRAND = '#c8553d';
const INK = '#0a0a0c';
/** Darunter zählt ein Kreis alle Events, auch die mit ungefährem Ort: so weit weg macht es keinen Unterschied. */
const OVERVIEW_ZOOM = 11;
/** Sammelmarker „ungefähr“ sitzen neben dem Ort: am selben Punkt liegt oft ein Kreis mit genauen Events. */
const APPROX_SHIFT: [number, number] = [24, -24];
/** Unter dieser Breite steht die Auswahl in der Liste unter der Karte, nicht im Fenster an der Markierung. */
const isPhone = () => window.matchMedia('(max-width: 767px)').matches;

interface EventMapProps {
  events: Event[];
  /** Zeile der Liste unter der Maus oder ausgewähltes Event: schwarz auf der Karte. */
  hoveredEventId: string | null;
  selectedEventId?: string | null;
  /** Klick auf eine Markierung; null, wenn daneben geklickt wurde. */
  onSelect?: (picked: { id: string; event: Event } | null) => void;
  /** Sichtbarer Ausschnitt nach jeder Bewegung. */
  onView?: (view: MapView) => void;
  /** Umrandeter Bereich der Filter. */
  area?: MapArea | null;
  /** Die Auswahl umfasst mehrere Tage: Schilder zeigen das Datum statt der Uhrzeit. */
  showDates?: boolean;
  /** Anfangsausschnitt, bis der Bereich geladen ist. */
  bundesland: Bundesland;
  flyToCoords?: { lat: number; lng: number; zoom: number } | null;
  /** Set of event IDs that matched followed artists — displayed as special markers */
  artistEventIds?: Set<string>;
  /** Set of event IDs that are paid-boosted — rendered unclustered + highlighted */
  boostedEventIds?: Set<string>;
}

function addBaseOverlays(m: mapboxgl.Map) {
  // 3D Terrain
  if (!m.getSource('mapbox-dem')) {
    m.addSource('mapbox-dem', { type: 'raster-dem', url: 'mapbox://mapbox.mapbox-terrain-dem-v1', tileSize: 512, maxzoom: 14 });
  }
  m.setTerrain({ source: 'mapbox-dem', exaggeration: 1.5 });
  if (!m.getLayer('sky')) {
    m.addLayer({ id: 'sky', type: 'sky', paint: { 'sky-type': 'atmosphere', 'sky-atmosphere-sun': [0.0, 0.0], 'sky-atmosphere-sun-intensity': 15 } });
  }

  // 3D Buildings
  const labelLayerId = m.getStyle().layers?.find(l => l.type === 'symbol' && l.layout?.['text-field'])?.id;
  if (!m.getLayer('3d-buildings')) {
    m.addLayer({
      id: '3d-buildings', source: 'composite', 'source-layer': 'building',
      filter: ['==', 'extrude', 'true'], type: 'fill-extrusion', minzoom: 14,
      paint: { 'fill-extrusion-color': '#ddd', 'fill-extrusion-height': ['get', 'height'], 'fill-extrusion-base': ['get', 'min_height'], 'fill-extrusion-opacity': 0.7 },
    }, labelLayerId);
  }
}

/** fn-25: gestrichelter Ring für Sammelmarker „Position ungefähr" — grenzt
 *  sie sichtbar von normalen Clustern ab (Kreis-Layer können nicht
 *  stricheln). Ein Bild pro Radius, damit Strichstärke und Strichlänge
 *  nicht mitskalieren. */
const APPROX_RING_RADII = [12, 16, 20, 24, 30] as const;
function addApproxRingImages(m: mapboxgl.Map) {
  const ratio = 2;
  for (const r of APPROX_RING_RADII) {
    const name = `approx-ring-${r}`;
    if (m.hasImage(name)) continue;
    const size = (r + 2) * 2;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size * ratio;
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;
    ctx.scale(ratio, ratio);
    const circumference = 2 * Math.PI * r;
    const seg = circumference / Math.round(circumference / 8);
    ctx.setLineDash([seg * 0.6, seg * 0.4]);
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#a63f29';
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, r, 0, 2 * Math.PI);
    ctx.stroke();
    m.addImage(name, ctx.getImageData(0, 0, canvas.width, canvas.height), { pixelRatio: ratio });
  }
}

/** Außen abdunkeln, Rand in Markenfarbe auf weißer Linie, unter den Markierungen. */
function drawArea(m: mapboxgl.Map, area: MapArea | null) {
  for (const id of ['area-mask', 'area-halo', 'area-line']) if (m.getLayer(id)) m.removeLayer(id);
  for (const id of ['area-mask', 'area']) if (m.getSource(id)) m.removeSource(id);
  if (!area) return;
  const below = m.getLayer('clusters') ? 'clusters' : undefined;
  const data = (coordinates: MapArea['polygons']): GeoJSON.Feature => ({ type: 'Feature', properties: {}, geometry: { type: 'MultiPolygon', coordinates } });
  m.addSource('area-mask', { type: 'geojson', data: data(maskPolygons(area.polygons)) });
  m.addSource('area', { type: 'geojson', data: data(area.polygons), ...(area.attribution ? { attribution: area.attribution } : {}) });
  m.addLayer({ id: 'area-mask', type: 'fill', source: 'area-mask', paint: { 'fill-color': INK, 'fill-opacity': area.overview ? 0.1 : 0.24, 'fill-antialias': false } }, below);
  const layout = { 'line-join': 'round', 'line-cap': 'round' } as const;
  m.addLayer({ id: 'area-halo', type: 'line', source: 'area', layout, paint: { 'line-color': '#fff', 'line-width': area.overview ? 3 : 6, 'line-opacity': 0.85 } }, below);
  m.addLayer({ id: 'area-line', type: 'line', source: 'area', layout, paint: { 'line-color': BRAND, 'line-width': area.overview ? 1.5 : 3 } }, below);
}

function EventMap({ events, hoveredEventId, selectedEventId = null, onSelect, onView, area = null, showDates = false, bundesland, flyToCoords, artistEventIds, boostedEventIds }: EventMapProps) {
  const t = useTranslations('MapPage');
  const locale = useLocale();
  // Die Markierungen leben außerhalb von React und lesen immer den letzten Stand.
  const live = useRef({ onSelect, onView, showDates, selectedEventId, adLabel: '' });
  live.current = { onSelect, onView, showDates, selectedEventId, adLabel: t('adSection') };
  const geolocateRef = useRef<mapboxgl.GeolocateControl | null>(null);
  const mapContainer = useRef<HTMLDivElement>(null);
  const map = useRef<mapboxgl.Map | null>(null);
  const markersOnScreen = useRef<Map<string, mapboxgl.Marker>>(new Map());
  const eventLookup = useRef<Map<string, Event>>(new Map());
  const artistIdsRef = useRef<Set<string>>(new Set());
  const boostedIdsRef = useRef<Set<string>>(new Set());
  /** Union of artist + boosted IDs — every event that must render UNCLUSTERED
   *  as a DOM marker rather than being folded into a Mapbox cluster. */
  const unclusteredIdsRef = useRef<Set<string>>(new Set());
  /** Currently-open hover popup across all markers. Closing the previous
      popup before opening a new one prevents two popups from fighting
      each other when markers overlap. */
  const activePopupRef = useRef<{ popup: mapboxgl.Popup; close: () => void } | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const refreshMarkersRef = useRef<() => void>(() => {});

  // fn-25: Liste hinter einem Sammelmarker „Position ungefähr". Der Container
  // hängt im Mapbox-Popup, React rendert die Liste per Portal hinein.
  const [approxList, setApproxList] = useState<{
    events: Event[];
    lngLat: [number, number];
    container: HTMLDivElement;
  } | null>(null);
  useEffect(() => {
    if (!approxList || !map.current) return;
    const popup = new mapboxgl.Popup({
      offset: 16,
      closeButton: false,
      maxWidth: '340px',
      className: 'bubble-mini-popup',
    })
      .setLngLat(approxList.lngLat)
      .setDOMContent(approxList.container)
      .addTo(map.current);
    // Nur die eigene Auswahl leeren: beim Klick auf einen anderen
    // Sammelmarker schließt Mapbox dieses Popup erst NACH dessen Auswahl.
    popup.on('close', () => setApproxList((cur) => (cur === approxList ? null : cur)));
    // Die Liste ist höher als ein Marker-Popup: ragt sie aus der Karte (vor
    // allem am Handy), die Karte so weit schieben, dass sie ganz sichtbar
    // ist. Unten mehr Rand für Logo und Namensnennung.
    const m = map.current;
    const bottomInset = 34;
    const fitFrame = requestAnimationFrame(() => {
      const el = popup.getElement();
      if (!el) return;
      const box = m.getContainer().getBoundingClientRect();
      const r = el.getBoundingClientRect();
      const over = (lo: number, hi: number, min: number, max: number) =>
        hi > max ? hi - max : lo < min ? lo - min : 0;
      const dx = over(r.left, r.right, box.left + 12, box.right - 12);
      const dy = over(r.top, r.bottom, box.top + 12, box.bottom - bottomInset);
      if (dx || dy) m.panBy([dx, dy], { duration: 300 });
    });
    return () => {
      cancelAnimationFrame(fitFrame);
      try { popup.remove(); } catch { /* map already removed */ }
    };
  }, [approxList]);
  // Filterwechsel: die Liste passt nicht mehr zum Marker.
  useEffect(() => { setApproxList(null); }, [events]);

  // fn-16 Marker-Hydration: der Points-Snapshot enthält keine Bild-URLs —
  // Marker starteten deshalb mit dem Kategorie-Fallback und bekamen das
  // echte Foto erst beim Hover (Popup-Lazy-Load). Sobald entclusterte
  // Punkt-Marker sichtbar werden, holen wir ihre Anzeige-Felder batchweise
  // über /api/events/details (gleiches Muster wie useDetailHydration in
  // der Liste, 15-min-Edge-Cache) und tauschen die Marker-Fotos direkt.
  // Cache lebt in einem Ref: eventLookup wird bei jedem events-Wechsel
  // neu aufgebaut, die Hydration-Daten sollen Filter-Wechsel überleben.
  const detailsCacheRef = useRef<Map<string, Partial<Event>>>(new Map());
  const hydrateQueueRef = useRef<Set<string>>(new Set());
  const hydrateInflightRef = useRef<Set<string>>(new Set());
  const hydrateTimerRef = useRef<number | null>(null);

  // Saved-event state — kept in a ref so save/unsave doesn't force markers to
  // rebuild. A dedicated effect toggles the `.marker-saved` class on existing
  // marker DOM nodes whenever the set changes. `toggleSaved` is also held in
  // a ref so the bubble-popup click handler (defined inside the marker
  // creation closure) always calls the latest implementation without
  // requiring marker re-creation.
  const { savedIds, toggleSaved } = useSavedEvents();
  const savedIdsRef = useRef<Set<string>>(savedIds);
  const toggleSavedRef = useRef(toggleSaved);
  useEffect(() => {
    savedIdsRef.current = savedIds;
    toggleSavedRef.current = toggleSaved;
    // Vorhandene Markierungen nachziehen (sie tragen Kurz-IDs, gemerkt sind UUIDs).
    refreshMarkersRef.current();
  }, [savedIds, toggleSaved]);

  // Router ref — held so the bubble-popup "Details öffnen" click handler
  // (which lives inside the marker creation closure) can call client-side
  // navigation instead of letting the <a> tag trigger a full page reload.
  // Full reload was the main reason "back to map" felt sluggish: every
  // navigation rebuilt the Mapbox instance from scratch.
  const router = useRouter();
  const routerRef = useRef(router);
  useEffect(() => { routerRef.current = router; }, [router]);

  // Keep artist / boosted / union ID refs in sync
  useEffect(() => {
    artistIdsRef.current = artistEventIds ?? new Set();
    boostedIdsRef.current = boostedEventIds ?? new Set();
    unclusteredIdsRef.current = new Set([
      ...artistIdsRef.current,
      ...boostedIdsRef.current,
    ]);
  }, [artistEventIds, boostedEventIds]);

  // Build event lookup
  useEffect(() => {
    eventLookup.current.clear();
    events.forEach(e => eventLookup.current.set(e.id, e));
  }, [events]);

  // Init map
  useEffect(() => {
    if (!mapContainer.current || map.current) return;

    map.current = new mapboxgl.Map({
      container: mapContainer.current,
      style: MAP_STYLE,
      language: locale,
      center: bundesland.center, zoom: bundesland.zoom, pitch: bundesland.pitch, bearing: bundesland.bearing,
      antialias: true, maxZoom: 18, minZoom: 5,
    });
    map.current.addControl(new mapboxgl.NavigationControl({ visualizePitch: true }), 'top-left');

    // Standort: ausgelöst vom Knopf „In meiner Nähe“, das eigene Symbol ist per CSS aus.
    const geolocate = new mapboxgl.GeolocateControl({
      positionOptions: { enableHighAccuracy: true },
      trackUserLocation: true,
      showUserHeading: true,
      showAccuracyCircle: false,
    });
    map.current.addControl(geolocate, 'top-left');
    geolocateRef.current = geolocate;

    // Mapbox `load` event = style + initial tiles loaded. In some
    // environments (CSP-restricted, slow tile CDN, or HMR after style
    // changes) the tile-load half stalls and `load` never fires — even
    // though the style itself (148 layers) is fully mounted. Without
    // mapReady=true the source-creation effect early-returns forever
    // and the map shows zero markers no matter how many events arrive
    // as props. Listen for `style.load` (fires earlier, only requires
    // the style spec) and fall back to a 3-second timer as a safety net.
    let readyFiredRef = false;
    const fireReady = () => {
      if (readyFiredRef) return;
      readyFiredRef = true;
      if (!map.current) return;
      addBaseOverlays(map.current);
      setMapReady(true);
    };
    map.current.on('load', fireReady);
    map.current.on('style.load', fireReady);
    // Belt-and-suspenders: if neither event fires within 3s, kick the
    // ready flag manually, but never before the style accepts sources.
    setTimeout(() => { if (map.current?.isStyleLoaded()) fireReady(); }, 3000);

    // Die Liste am Handy ändert die Höhe der Karte, ohne dass sich das Fenster ändert.
    const sizeWatch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => map.current?.resize());
    sizeWatch?.observe(mapContainer.current);
    return () => { sizeWatch?.disconnect(); map.current?.remove(); map.current = null; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Bereich der Filter umranden und hinfahren. Beim ersten Mal ohne Fahrt, und
  // gar nicht, wenn die Seite mit einer Position kommt (Adresse, Standort).
  const areaKeyRef = useRef<string | null>(null);
  const hasPositionRef = useRef(false);
  hasPositionRef.current = !!flyToCoords;
  useEffect(() => {
    const m = map.current;
    if (!m || !mapReady || !area) return;
    drawArea(m, area);
    const before = areaKeyRef.current;
    if (before === area.key) return;
    areaKeyRef.current = area.key;
    if (before === null && hasPositionRef.current) return;
    const phone = isPhone();
    const [west, south, east, north] = area.bbox;
    m.fitBounds([[west, south], [east, north]], {
      // Am Handy liegen Suche und Filter oben auf der Karte.
      padding: phone ? { top: 132, bottom: 30, left: 18, right: 18 } : 44,
      pitch: 0,
      bearing: 0,
      maxZoom: 13,
      // easeTo statt flyTo: große Sprünge ließen sonst Kacheln fehlen (3D-Gelände).
      linear: true,
      duration: before === null ? 0 : 1200,
    });
  }, [area, mapReady]);

  // Klick neben die Markierungen hebt die Auswahl auf.
  useEffect(() => {
    const m = map.current;
    if (!m || !mapReady) return;
    const clear = () => { activePopupRef.current?.close(); live.current.onSelect?.(null); };
    const report = () => {
      const b = m.getBounds();
      if (b) live.current.onView?.({ bbox: [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()], zoom: m.getZoom() });
    };
    m.on('click', clear);
    m.on('moveend', report);
    return () => { m.off('click', clear); m.off('moveend', report); };
  }, [mapReady]);

  // ─── URL state writeback ───────────────────────────────────────────
  // Persist map center+zoom into the URL so a navigate-away + back lands
  // the user exactly where they left off instead of resetting to the
  // bundesland default. MapPageClient already reads `lat/lng/zoom` from
  // searchParams on mount, so all we have to do is keep the URL in sync
  // while the user pans/zooms.
  //
  // We use `window.history.replaceState` directly rather than
  // `router.replace` to avoid triggering Next.js router internals on
  // every move — this is a pure URL-bar update with no re-render.
  // Throttled to 250ms after the last move so quick pans don't spam
  // history. `replaceState` (not pushState) so the back button still
  // takes the user out of the map, not through every panned position.
  useEffect(() => {
    if (!map.current || !mapReady) return;
    const m = map.current;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const handle = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        const c = m.getCenter();
        const z = m.getZoom();
        const params = new URLSearchParams(window.location.search);
        params.set('lat', c.lat.toFixed(5));
        params.set('lng', c.lng.toFixed(5));
        params.set('zoom', z.toFixed(2));
        window.history.replaceState(null, '', `${window.location.pathname}?${params.toString()}`);
      }, 250);
    };
    m.on('moveend', handle);
    return () => {
      if (timer) clearTimeout(timer);
      m.off('moveend', handle);
    };
  }, [mapReady]);

  // Fenster an der Markierung (Maus): Bild, Titel, Zeit und Ort, dazu
  // „Details“ und Merken. HTML-Text für mapboxgl.Popup.setHTML, die Klicks
  // hängt wireBubbleButtons an.
  const createPopupHTML = useCallback((event: Event) => {
    // fn-16 Points-Modus: Punkte haben keinen Titel/Slug — das Popup
    // rendert dann einen Lade-Zustand; openPopup lädt das volle Event
    // via /api/events/[id] nach und ersetzt das HTML. Ohne Slug wäre
    // buildEventUrlV2 eine kaputte URL → '#' bis zum Nachladen.
    const isPoint = !event.title;
    const date = new Date(event.start_date).toLocaleDateString(DE_LOCALE, { weekday: 'short', day: 'numeric', month: 'short', timeZone: EVENT_TZ });
    const time = isPoint ? null : formatTime(event.start_date);
    const saved = savedIdsRef.current.has(event.id);
    // Short-IDs (Slice 2) matchen nicht gegen die Voll-UUIDs aus
    // useBoostedIds — das dekodierte is_boosted-Flag deckt Punkte ab.
    const isAd = boostedIdsRef.current.has(event.id)
      || !!(event as { is_boosted?: boolean }).is_boosted;
    const canonicalUrl = isPoint ? '#' : buildEventUrlV2(event);
    const imgUrl = getEventImage(event.image_url, event.category, event.title, event.bundesland);
    const fallbackUrl = getCategoryFallbackImage(event.category, event.title, event.bundesland);

    const isFree = event.price_text
      ? /\b(frei|gratis|kostenlos|free|eintritt\s*frei)\b/i.test(event.price_text)
      : event.price_min === 0;
    const price = isFree ? 'Gratis' : event.price_min ? `ab ${event.price_min.toLocaleString(DE_LOCALE, { maximumFractionDigits: 2 })} €` : '';

    // Bookmark icon — outline when not saved, filled when saved.
    const bookmarkSVG = (filled: boolean) =>
      filled
        ? `<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>`
        : `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>`;

    return `<div class="lt-pop">
      <img src="${escapeHtml(imgUrl)}" alt="" onerror="this.onerror=null;this.src='${escapeHtml(fallbackUrl)}'" />
      <div class="lt-pop-text">
        ${isAd ? `<span class="lt-pop-ad">${escapeHtml(live.current.adLabel)}</span>` : ''}
        <strong>${isPoint ? 'Lädt …' : escapeHtml(decodeEntities(event.title))}</strong>
        <span class="lt-pop-when">${date}${time ? `, ${time}` : ''}</span>
        <span class="lt-pop-where">${[event.location_name ? escapeHtml(decodeEntities(event.location_name)) : '', price].filter(Boolean).join(', ')}</span>
        <div class="lt-pop-act">
          <a href="${escapeHtml(canonicalUrl)}" data-bubble-details="${event.id}">Details</a>
          <button type="button" data-bubble-save="${event.id}" ${isPoint ? 'disabled' : ''} aria-label="${saved ? 'Aus gespeichert entfernen' : 'Speichern'}" aria-pressed="${saved}">${bookmarkSVG(saved)}</button>
        </div>
      </div>
    </div>`;
  }, []);

  // fn-25 C5: Events ohne belegte Position (Gemeinde-/PLZ-Mittelpunkt,
  // unbestätigt) bekommen keinen Event-Pin. Sie liegen in einer eigenen
  // Quelle, die nur Sammelmarker rendert („N Events · Ort unbestätigt").
  const gatingOn = locationGatingEnabled();
  const isApproximate = useCallback(
    (e: Event) => gatingOn && !locationOutputs(e, { enforce: true }).pin,
    [gatingOn],
  );

  // Helper: build GeoJSON from events with jitter for overlapping coords
  const buildGeoJSON = useCallback((eventList: typeof events): GeoJSON.FeatureCollection => {
    const eventsWithCoords = eventList.filter(e => e.latitude && e.longitude && !isApproximate(e));
    const coordCounts = new Map<string, number>();
    const jitteredEvents = eventsWithCoords.map(e => {
      const key = `${e.latitude!.toFixed(5)}_${e.longitude!.toFixed(5)}`;
      const idx = coordCounts.get(key) || 0;
      coordCounts.set(key, idx + 1);
      if (idx === 0) return { ...e };
      const angle = (idx * 2.399) % (2 * Math.PI);
      const offset = 0.0003 * Math.ceil(idx / 6);
      return { ...e, latitude: e.latitude! + Math.sin(angle) * offset, longitude: e.longitude! + Math.cos(angle) * offset };
    });
    return {
      type: 'FeatureCollection',
      features: jitteredEvents.map(e => ({
        type: 'Feature',
        properties: { id: e.id, title: e.title, image_url: e.image_url || '' },
        geometry: { type: 'Point', coordinates: [e.longitude!, e.latitude!] },
      })),
    };
  }, [isApproximate]);

  /** Sammelmarker-Quelle: ungefähre Positionen ohne Jitter, ohne Pins. */
  const buildApproxGeoJSON = useCallback((eventList: typeof events): GeoJSON.FeatureCollection => ({
    type: 'FeatureCollection',
    features: eventList
      .filter(e => e.latitude && e.longitude && isApproximate(e))
      .map(e => ({
        type: 'Feature' as const,
        properties: { id: e.id, district: e.district ?? '', bundesland: e.bundesland ?? '' },
        geometry: { type: 'Point' as const, coordinates: [e.longitude!, e.latitude!] },
      })),
  }), [isApproximate]);

  // Track whether source+layers are already initialized
  const sourceInitialized = useRef(false);

  // Update GeoJSON data without recreating source/layers (prevents flicker)
  useEffect(() => {
    if (!map.current || !mapReady) return;
    const m = map.current;

    // Kein Warten auf isStyleLoaded(): das ist schon false, solange Kacheln oder
    // die eben gezeichnete Umrandung laden. mapReady kommt erst nach style.load.
    const geojson = buildGeoJSON(events);
    const approxGeojson = buildApproxGeoJSON(events);

    // Build separate GeoJSON for events that must NOT cluster: artist matches
    // AND paid-boosted events both live in the dedicated unclustered source.
    const artistIds = unclusteredIdsRef.current;
    const artistGeojson: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features: artistIds.size > 0
        ? events
            .filter(e => artistIds.has(e.id) && e.latitude && e.longitude)
            .map(e => ({
              type: 'Feature' as const,
              properties: { id: e.id, title: e.title, image_url: e.image_url || '' },
              geometry: { type: 'Point' as const, coordinates: [e.longitude!, e.latitude!] },
            }))
        : [],
    };

    // Filter artist events OUT of the main clustered source to avoid duplicates
    const mainGeojson: GeoJSON.FeatureCollection = artistIds.size > 0
      ? { ...geojson, features: geojson.features.filter(f => !artistIds.has(f.properties?.id)) }
      : geojson;

    const overviewGeojson: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features: [
        ...mainGeojson.features,
        ...approxGeojson.features.map((f) => ({ ...f, properties: { id: f.properties?.id, approx: 1 } })),
      ],
    };

    // If source already exists, just update the data — no full teardown needed
    if (sourceInitialized.current && m.getSource('events')) {
      (m.getSource('events') as mapboxgl.GeoJSONSource).setData(mainGeojson);
      if (m.getSource('artist-events')) {
        (m.getSource('artist-events') as mapboxgl.GeoJSONSource).setData(artistGeojson);
      }
      if (m.getSource('approx-events')) {
        (m.getSource('approx-events') as mapboxgl.GeoJSONSource).setData(approxGeojson);
      }
      (m.getSource('overview') as mapboxgl.GeoJSONSource | undefined)?.setData(overviewGeojson);
      // Don't return — let the marker update logic below run
    } else {
      // First time: create source + layers — remove layers before source
      for (const layerId of ['overview-approx', 'overview-count', 'overview-clusters', 'approx-count', 'approx-marker', 'unclustered-artist-point', 'unclustered-point', 'cluster-count', 'clusters']) {
        if (m.getLayer(layerId)) m.removeLayer(layerId);
      }
      if (m.getSource('artist-events')) m.removeSource('artist-events');
      if (m.getSource('approx-events')) m.removeSource('approx-events');
      if (m.getSource('overview')) m.removeSource('overview');
      if (m.getSource('events')) m.removeSource('events');

      markersOnScreen.current.forEach(marker => marker.remove());
      markersOnScreen.current.clear();

      m.addSource('events', {
        type: 'geojson',
        data: mainGeojson,
        cluster: true,
        // Bis 16 gebündelt: vor einem Haus mit vielen Terminen stünden sonst
        // Dutzende Punkte. 17 und 18 (die nächste Stufe) zeigen jedes Event.
        clusterMaxZoom: 16,
        clusterRadius: 60,
      });

      // Artist events: separate source, NO clustering
      m.addSource('artist-events', {
        type: 'geojson',
        data: artistGeojson,
      });

      // fn-25: ungefähre Positionen — clustern bis zur höchsten Zoomstufe,
      // Einzelpunkte erscheinen als Sammelmarker mit Zähler „1".
      m.addSource('approx-events', {
        type: 'geojson',
        data: approxGeojson,
        cluster: true,
        clusterMaxZoom: 22,
        clusterRadius: 60,
      });

      m.addSource('overview', { type: 'geojson', data: overviewGeojson, cluster: true, clusterMaxZoom: OVERVIEW_ZOOM, clusterRadius: 60 });

      sourceInitialized.current = true;

    // Kreise mit Anzahl, einmal für die Übersicht und einmal für die Nähe
    const addClusterLayers = (circleId: string, countId: string, source: string, range: { minzoom?: number; maxzoom?: number }) => {
      m.addLayer({
        id: circleId,
        type: 'circle',
        source,
        ...range,
        filter: ['has', 'point_count'],
        paint: {
          'circle-color': BRAND,
          'circle-radius': ['step', ['get', 'point_count'], 16, 10, 20, 50, 23, 100, 27, 1000, 32],
          'circle-stroke-width': 2.5,
          'circle-stroke-color': '#fff',
          // Kreise liegen sonst im Gelände und kippen mit ihm.
          'circle-pitch-alignment': 'viewport',
        },
      });
      m.addLayer({
        id: countId,
        type: 'symbol',
        source,
        ...range,
        filter: ['has', 'point_count'],
        layout: {
          'text-field': '{point_count_abbreviated}',
          'text-font': ['DIN Pro Bold', 'Arial Unicode MS Bold'],
          'text-size': ['step', ['get', 'point_count'], 15, 10, 16, 100, 17],
          'text-allow-overlap': true,
        },
        paint: { 'text-color': INK },
      });
      // Klick auf den Kreis: hineinzoomen, bis er sich teilt
      m.on('click', circleId, (e) => {
        const feature = e.features?.[0];
        const clusterId = feature?.properties?.cluster_id as number | undefined;
        if (!feature || clusterId == null) return;
        const center = (feature.geometry as GeoJSON.Point).coordinates as [number, number];
        (m.getSource(source) as mapboxgl.GeoJSONSource | undefined)?.getClusterExpansionZoom(clusterId, (err, zoom) => {
          if (!err && zoom) m.flyTo({ center, zoom, duration: 800 });
        });
      });
      m.on('mouseenter', circleId, () => { m.getCanvas().style.cursor = 'pointer'; });
      m.on('mouseleave', circleId, () => { m.getCanvas().style.cursor = ''; });
    };
    addClusterLayers('clusters', 'cluster-count', 'events', { minzoom: OVERVIEW_ZOOM });

    // Invisible unclustered points (we render DOM markers for these)
    m.addLayer({
      id: 'unclustered-point',
      type: 'circle',
      source: 'events',
      minzoom: OVERVIEW_ZOOM,
      filter: ['!', ['has', 'point_count']],
      paint: {
        'circle-radius': 0,
        'circle-opacity': 0,
      },
    });

    // Invisible artist-event points (separate unclustered source)
    m.addLayer({
      id: 'unclustered-artist-point',
      type: 'circle',
      source: 'artist-events',
      paint: {
        'circle-radius': 0,
        'circle-opacity': 0,
      },
    });

    // fn-25: Sammelmarker für ungefähre Positionen (Cluster UND Einzelpunkte
    // sehen gleich aus — es gibt hier keinen Event-Pin). Gestrichelter Ring
    // statt Vollkreis: diese Marker lösen sich beim Zoomen nie auf und
    // dürfen deshalb nicht wie normale Cluster aussehen.
    addApproxRingImages(m);
    m.addLayer({
      id: 'approx-marker',
      type: 'circle',
      source: 'approx-events',
      minzoom: OVERVIEW_ZOOM,
      paint: {
        'circle-color': '#fff',
        'circle-translate': APPROX_SHIFT,
        'circle-pitch-alignment': 'viewport',
        'circle-radius': ['case', ['has', 'point_count'], ['step', ['get', 'point_count'], 16, 10, 20, 50, 24, 100, 30], 12],
      },
    });
    m.addLayer({
      id: 'approx-count',
      type: 'symbol',
      source: 'approx-events',
      minzoom: OVERVIEW_ZOOM,
      layout: {
        // Ring-Radien = circle-radius-Stufen oben (APPROX_RING_RADII).
        'icon-image': ['case', ['has', 'point_count'], ['step', ['get', 'point_count'], 'approx-ring-16', 10, 'approx-ring-20', 50, 'approx-ring-24', 100, 'approx-ring-30'], 'approx-ring-12'],
        'icon-allow-overlap': true,
        'text-field': ['case', ['has', 'point_count'], ['get', 'point_count_abbreviated'], '1'],
        'text-font': ['DIN Pro Medium', 'Arial Unicode MS Bold'],
        'text-size': 12,
        'text-allow-overlap': true,
      },
      paint: { 'text-color': INK, 'icon-translate': APPROX_SHIFT, 'text-translate': APPROX_SHIFT },
    });
    // Klick auf den Sammelmarker: Teilt sich der Cluster beim Zoomen noch,
    // wird hineingezoomt (wie bei normalen Clustern). Liegen alle Punkte auf
    // derselben Koordinate, öffnet sich die Liste der Events an diesem Ort.
    m.on('click', 'approx-marker', (e) => {
      const f = e.features?.[0];
      if (!f) return;
      const coords = (f.geometry as GeoJSON.Point).coordinates as [number, number];
      const openList = (ids: unknown[]) => {
        const list = ids
          .map((id) => eventLookup.current.get(String(id)))
          .filter((ev): ev is Event => !!ev);
        if (list.length === 0) return;
        activePopupRef.current?.close();
        setApproxList({ events: sortApproxEvents(list), lngLat: coords, container: document.createElement('div') });
      };
      const clusterId = f.properties?.cluster_id as number | undefined;
      if (clusterId == null) {
        openList([f.properties?.id]);
        return;
      }
      const source = m.getSource('approx-events') as mapboxgl.GeoJSONSource | undefined;
      if (!source) return;
      source.getClusterExpansionZoom(clusterId, (err, zoom) => {
        if (err || zoom == null) return;
        if (approxClusterAction(zoom, m.getMaxZoom()) === 'zoom') {
          m.flyTo({ center: coords, zoom, duration: 800 });
          return;
        }
        source.getClusterLeaves(clusterId, (f.properties?.point_count as number | undefined) ?? 0, 0, (leafErr, leaves) => {
          if (leafErr || !leaves) return;
          openList(leaves.map((leaf) => leaf.properties?.id));
        });
      });
    });
    m.on('mouseenter', 'approx-marker', () => { m.getCanvas().style.cursor = 'pointer'; });
    m.on('mouseleave', 'approx-marker', () => { m.getCanvas().style.cursor = ''; });

    addClusterLayers('overview-clusters', 'overview-count', 'overview', { maxzoom: OVERVIEW_ZOOM });
    // Einzelnes Event mit ungefährem Ort: gleicher Ring wie in der Nähe.
    m.addLayer({
      id: 'overview-approx',
      type: 'symbol',
      source: 'overview',
      maxzoom: OVERVIEW_ZOOM,
      filter: ['all', ['!', ['has', 'point_count']], ['==', ['get', 'approx'], 1]],
      layout: { 'icon-image': 'approx-ring-12', 'icon-allow-overlap': true, 'text-field': '1', 'text-font': ['DIN Pro Medium', 'Arial Unicode MS Bold'], 'text-size': 12, 'text-allow-overlap': true },
      paint: { 'text-color': INK, 'text-halo-color': '#fff', 'text-halo-width': 6 },
    });
    m.on('click', 'overview-approx', (e) => {
      const feature = e.features?.[0];
      const ev = eventLookup.current.get(String(feature?.properties?.id));
      if (!feature || !ev) return;
      activePopupRef.current?.close();
      setApproxList({ events: [ev], lngLat: (feature.geometry as GeoJSON.Point).coordinates as [number, number], container: document.createElement('div') });
    });
    m.on('mouseenter', 'overview-approx', () => { m.getCanvas().style.cursor = 'pointer'; });
    m.on('mouseleave', 'overview-approx', () => { m.getCanvas().style.cursor = ''; });
    } // end of else (first-time source+layer setup)

    // ── fn-16 Marker-Hydration (siehe Ref-Kommentare oben) ────────────
    // Debounced (300 ms): updateMarkers feuert pro Render-Frame beim
    // Pannen/Zoomen — erst wenn die Kamera kurz ruht, wird gefetcht.
    // IDs sortiert + 48er-Chunks (API-Limit): gleicher Viewport ⇒
    // identische URLs ⇒ Browser-/Edge-Cache-HITs beim Zurückpannen.
    const HYDRATE_ID_RE = /^[0-9a-f]{12}$/;
    const flushHydration = () => {
      const pending = [...hydrateQueueRef.current]
        .filter((id) => !detailsCacheRef.current.has(id) && !hydrateInflightRef.current.has(id))
        .sort();
      hydrateQueueRef.current.clear();
      for (let i = 0; i < pending.length; i += 48) {
        const chunk = pending.slice(i, i + 48);
        chunk.forEach((id) => hydrateInflightRef.current.add(id));
        fetch(`/api/events/details?ids=${chunk.join(',')}`)
          .then((r) => (r.ok ? r.json() : null))
          .then((data: { events?: Array<Partial<Event> & { id: string }> } | null) => {
            for (const d of data?.events ?? []) {
              // Cache-Key = Kurz-ID (Marker/Snapshot-Format); im Payload
              // bleibt die volle UUID als id — gleiche Semantik wie der
              // Hover-Fetch (/api/events/[id]): Save-Button (saved_events
              // erwartet UUIDs) und kanonische Detail-URL funktionieren.
              const sid = String(d.id).replace(/-/g, '').slice(0, 12).toLowerCase();
              detailsCacheRef.current.set(sid, d);
            }
            for (const id of chunk) {
              hydrateInflightRef.current.delete(id);
              // Nicht gefunden (z. B. depubliziert) → leerer Eintrag,
              // sonst fragt jeder Marker-Rebuild die ID endlos neu an.
              if (!detailsCacheRef.current.has(id)) detailsCacheRef.current.set(id, {});
              const det = detailsCacheRef.current.get(id)!;
              const base = eventLookup.current.get(id);
              if (!base) continue;
              const merged = { ...base, ...det } as Event;
              // Lookup mitziehen: ein späterer Marker-Rebuild (offscreen →
              // wieder sichtbar) startet dann direkt mit echten Daten.
              eventLookup.current.set(id, merged);
            }
            refreshMarkersRef.current();
          })
          .catch(() => {
            // Netzfehler: freigeben — der nächste Marker-Rebuild queued erneut.
            chunk.forEach((id) => hydrateInflightRef.current.delete(id));
          });
      }
    };
    const scheduleHydration = () => {
      if (hydrateTimerRef.current != null) return;
      hydrateTimerRef.current = window.setTimeout(() => {
        hydrateTimerRef.current = null;
        flushHydration();
      }, 300);
    };

    // Beschriftung und Stufe jeder Markierung nachziehen. Nicht je Bild: nur
    // wenn die Karte steht, Details eintreffen oder Markierungen wechseln.
    const isPromoted = (id: string, ev: Event) => boostedIdsRef.current.has(id) || boostedIdsRef.current.has(ev.id) || !!ev.is_boosted;
    const refreshMarkers = () => {
      const { showDates: dates, selectedEventId: selected, adLabel } = live.current;
      const spots: MarkerSpot[] = [];
      const parts = new Map<string, { body: HTMLElement; ev: Event; label: string }>();
      markersOnScreen.current.forEach((marker, markerId) => {
        const id = markerId.slice('marker-'.length);
        const ev = eventLookup.current.get(id);
        const body = marker.getElement().firstElementChild as HTMLElement | null;
        if (!ev || !body) return;
        const promoted = isPromoted(id, ev);
        const time = ev.title != null ? formatTime(ev.start_date) : null;
        const day = dates ? new Date(ev.start_date).toLocaleDateString(DE_LOCALE, { day: 'numeric', month: 'short', timeZone: EVENT_TZ }) : null;
        const label = promoted ? adLabel : day ?? time ?? '';
        const card = [promoted && adLabel, day, time].filter(Boolean).join(', ');
        const { x, y } = m.project(marker.getLngLat());
        spots.push({ id, x, y, titled: ev.title != null, labelled: label !== '', rank: (promoted ? 2e6 : 0) + (id === selected ? 1e6 : 0) + (ev.event_score ?? 0), promoted });
        parts.set(id, { body, ev, label });
        body.dataset.card = card;
        body.classList.toggle('marker-saved', savedIdsRef.current.has(ev.id));
      });
      const stages = markerStages(spots, m.getZoom());
      parts.forEach(({ body, ev, label }, id) => {
        const stage = stages.get(id) ?? 'dot';
        body.dataset.stage = stage;
        body.classList.toggle('is-selected', id === live.current.selectedEventId);
        const [img, text] = body.children as unknown as [HTMLImageElement, HTMLElement];
        // Bilder erst, wenn eine Karte sie zeigt.
        if (stage === 'card') {
          const src = getEventImage(ev.image_url, ev.category, ev.title, ev.bundesland);
          if (img.dataset.src !== src) {
            img.dataset.src = src;
            img.src = src;
          }
        }
        (text.firstElementChild as HTMLElement).textContent = stage === 'card' ? body.dataset.card! : label;
        const title = ev.title != null ? decodeEntities(ev.title) : '';
        (text.lastElementChild as HTMLElement).textContent = title;
        body.setAttribute('aria-label', [title, body.dataset.card].filter(Boolean).join(', ') || 'Event');
      });
    };
    refreshMarkersRef.current = refreshMarkers;

    /** Quelle der Einzelmarkierungen auf dieser Zoomstufe. */
    const pointSource = () => (m.getZoom() < OVERVIEW_ZOOM ? 'overview' : 'events');

    // Function to render DOM markers for unclustered points
    const updateMarkers = () => {
      if (!m.getSource('events')) return;
      const features = m.querySourceFeatures(pointSource()).filter((f) => !f.properties?.approx);
      // Artist-events come from a stable in-memory source — building features
      // directly from the event lookup avoids querySourceFeatures returning
      // transient empty/partial results during map interactions (which caused
      // markers to be removed and re-created every frame → flicker on hover).
      // Artist events at identical coordinates (e.g. multi-day tour stops at the
      // same venue) must be jittered apart; otherwise two markers sit on the
      // exact same pixel and the cursor randomly hits one or the other →
      // popup content flips between the overlapping events.
      const artistCoordCounts = new Map<string, number>();
      const artistFeatures = Array.from(unclusteredIdsRef.current)
        .map((id) => {
          const ev = eventLookup.current.get(id);
          if (!ev || ev.latitude == null || ev.longitude == null) return null;
          const key = `${ev.latitude.toFixed(5)}_${ev.longitude.toFixed(5)}`;
          const idx = artistCoordCounts.get(key) ?? 0;
          artistCoordCounts.set(key, idx + 1);
          let lat = ev.latitude;
          let lng = ev.longitude;
          if (idx > 0) {
            const angle = (idx * 2.399) % (2 * Math.PI);
            const offset = 0.0003 * Math.ceil(idx / 6);
            lat += Math.sin(angle) * offset;
            lng += Math.cos(angle) * offset;
          }
          const feature: GeoJSON.Feature = {
            type: 'Feature',
            properties: { id },
            geometry: {
              type: 'Point',
              coordinates: [lng, lat],
            },
          };
          return feature;
        })
        .filter((f): f is GeoJSON.Feature => f !== null);
      const allFeatures = [...features, ...artistFeatures];
      const newMarkerIds = new Set<string>();
      let changed = false;

      for (const feature of allFeatures) {
        if (feature.properties?.cluster) continue; // Skip clusters

        const id = feature.properties?.id;
        if (!id) continue;
        const markerId = `marker-${id}`;
        newMarkerIds.add(markerId);

        if (markersOnScreen.current.has(markerId)) continue; // Already rendered

        let event = eventLookup.current.get(id);
        if (!event) continue;
        // Bereits hydratisierte Punkte (Cache überlebt events-Wechsel):
        // Marker startet direkt mit echtem Bild + vollem Popup-Inhalt.
        // Die id wird dabei bewusst zur vollen UUID (aus dem Detail-Row),
        // wie beim Hover-Fetch — Save-Button braucht UUIDs.
        if (event.title == null) {
          const hydrated = detailsCacheRef.current.get(id);
          if (hydrated) event = { ...event, ...hydrated } as Event;
        }

        const coords = (feature.geometry as GeoJSON.Point).coordinates;

        // Two-element structure — CRITICAL:
        //   el (root)  : gets Mapbox's inline style `transform: translate(x,y)
        //                translate(-50%,-50%)`. No classes that define CSS
        //                transforms, otherwise the hover rule `transform: scale`
        //                would OVERRIDE the translate and the marker would
        //                teleport to (0,0) = top-left of the map container.
        //   body (child): holds all visual styling and the hover scale. Its
        //                 transform is independent of the root's translate.
        const el = document.createElement('div');
        const body = document.createElement('button');
        body.type = 'button';
        body.className = `lt-mk${artistIdsRef.current.has(id) ? ' marker-artist' : ''}`;
        body.dataset.stage = 'dot';
        const img = document.createElement('img');
        img.alt = '';
        const fallbackUrl = getCategoryFallbackImage(event.category, event.title, event.bundesland);
        img.onerror = () => { if (!img.src.endsWith(fallbackUrl)) img.src = fallbackUrl; };
        const text = document.createElement('span');
        text.append(document.createElement('b'), document.createElement('span'));
        body.append(img, text);
        el.setAttribute('role', 'presentation');
        changed = true;
        el.appendChild(body);

        const marker = new mapboxgl.Marker({ element: el })
          .setLngLat([coords[0], coords[1]])
          .addTo(m);

        // Fenster erst beim Überfahren oder Klicken anlegen.
        let popup: mapboxgl.Popup | null = null;
        let popupIsOpen = false;
        /** Angeklickt: das Fenster bleibt offen, bis woanders geklickt wird. */
        let pinned = false;
        let closeTimer: ReturnType<typeof setTimeout> | null = null;
        // fn-16: Punkte (title=null) werden beim ersten Hover per
        // /api/events/[id] (CDN 1 h) zum vollen Event angereichert —
        // liveEvent zeigt immer auf die beste bekannte Version.
        let liveEvent = event;

        // Button-Verdrahtung des Bubble-HTML — separat, weil setHTML beim
        // Lazy-Anreichern den Popup-Inhalt ersetzt und die Listener der
        // alten DOM-Knoten verwirft (Container-Listener überleben).
        const wireBubbleButtons = (pe: HTMLElement) => {
          // "Details öffnen" — navigate via Next.js client-side router
          // instead of letting the <a> tag trigger a full page load.
          // preventDefault stops the default navigation; routerRef.push
          // does a soft transition that preserves the bfcache + the
          // already-loaded Mapbox tiles & vector source for when the
          // user navigates back. The href stays in place so middle-
          // click / right-click "open in new tab" still works.
          pe.querySelector<HTMLAnchorElement>('a[data-bubble-details]')?.addEventListener('click', (e) => {
            // Respect modifier-clicks (cmd/ctrl/middle) → let the
            // browser open in new tab.
            const me = e as MouseEvent;
            if (me.metaKey || me.ctrlKey || me.shiftKey || me.button === 1) return;
            e.preventDefault();
            const href = (e.currentTarget as HTMLAnchorElement).getAttribute('href') ?? '';
            closeSelf();
            if (href && href !== '#') routerRef.current.push(href);
          });
          // "Speichern" — toggles supabase saved_events via the
          // SavedEvents context. Optimistic; the icon state is
          // re-rendered from `savedIdsRef` afterwards.
          const saveBtn = pe.querySelector<HTMLButtonElement>('button[data-bubble-save]');
          saveBtn?.addEventListener('click', async (e) => {
            e.preventDefault();
            e.stopPropagation();
            const result = await toggleSavedRef.current(liveEvent.id);
            if (result === 'noop') return;
            // Zeichen neu setzen: gefüllt heißt gemerkt.
            const isSaved = savedIdsRef.current.has(liveEvent.id);
            saveBtn.setAttribute('aria-pressed', String(isSaved));
            saveBtn.setAttribute(
              'aria-label',
              isSaved ? 'Aus gespeichert entfernen' : 'Speichern',
            );
            saveBtn.innerHTML = isSaved
              ? `<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>`
              : `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>`;
          });
        };

        const closeSelf = () => {
          if (closeTimer) { clearTimeout(closeTimer); closeTimer = null; }
          pinned = false;
          body.classList.remove('is-open');
          if (popupIsOpen) {
            popup?.remove();
            popupIsOpen = false;
          }
        };

        const openPopup = () => {
          if (closeTimer) { clearTimeout(closeTimer); closeTimer = null; }
          if (popupIsOpen) return;
          // Close any other marker's popup immediately — prevents two popups
          // from fighting when markers overlap.
          if (activePopupRef.current && activePopupRef.current.popup !== popup) {
            activePopupRef.current.close();
          }
          body.classList.add('is-open');
          // Inzwischen geladene Details nutzen, statt sie noch einmal zu holen.
          if (!liveEvent.title) liveEvent = eventLookup.current.get(id) ?? liveEvent;
          if (!popup) {
            popup = new mapboxgl.Popup({
              closeButton: false,
              closeOnClick: false,
              maxWidth: '340px',
              className: 'bubble-mini-popup',
            }).setHTML(createPopupHTML(liveEvent));
            popup.on('open', () => {
              const pe = popup?.getElement();
              if (!pe) return;
              pe.addEventListener('mouseenter', () => {
                if (closeTimer) { clearTimeout(closeTimer); closeTimer = null; }
              });
              pe.addEventListener('mouseleave', () => {
                scheduleClose();
              });
              wireBubbleButtons(pe);
            });
            // fn-16 Points-Modus: Punkt ohne Titel → volles Event lazy
            // nachladen (CDN 1 h), Popup-HTML ersetzen und Buttons neu
            // verdrahten (die Container-Listener oben überleben setHTML,
            // die Content-Listener nicht).
            if (!liveEvent.title) {
              fetch(`/api/events/${id}`)
                .then((r) => (r.ok ? r.json() : null))
                .then((full: Event | null) => {
                  if (!full || !full.id || !popup) return;
                  liveEvent = full;
                  eventLookup.current.set(id, full);
                  popup.setHTML(createPopupHTML(full));
                  const pe = popup.getElement();
                  if (pe) wireBubbleButtons(pe);
                  refreshMarkersRef.current();
                  if (live.current.selectedEventId === id) live.current.onSelect?.({ id, event: full });
                })
                .catch(() => { /* Popup bleibt im Lade-Zustand — nächster Hover versucht es via 'open' erneut nicht; selten, CDN-gecachter Endpoint */ });
            }
          }
          popup.setOffset(body.dataset.stage === 'card' ? 80 : 24);
          popup.setLngLat([coords[0], coords[1]]).addTo(m);
          popupIsOpen = true;
          activePopupRef.current = { popup, close: closeSelf };
        };

        const scheduleClose = () => {
          if (pinned) return;
          if (closeTimer) clearTimeout(closeTimer);
          closeTimer = setTimeout(() => {
            const pe = popup?.getElement();
            const hoveringPopup = pe?.matches(':hover');
            const hoveringMarker = el.matches(':hover');
            if (!hoveringPopup && !hoveringMarker && popupIsOpen) {
              closeSelf();
              if (activePopupRef.current?.popup === popup) {
                activePopupRef.current = null;
              }
            }
            closeTimer = null;
          }, 250);
        };

        // Karten tragen schon alles, was das Fenster beim Überfahren zeigt.
        el.addEventListener('mouseenter', () => { if (!isPhone() && body.dataset.stage !== 'card') openPopup(); });
        el.addEventListener('mouseleave', scheduleClose);
        body.addEventListener('click', (e) => {
          // Sonst gilt der Klick auch der Karte und hebt die Auswahl gleich auf.
          e.stopPropagation();
          const picked = eventLookup.current.get(id) ?? liveEvent;
          if (isPhone()) {
            // Oben liegen Suche und Filter, also etwas unter die Mitte.
            m.easeTo({ center: [coords[0], coords[1]], offset: [0, 60], duration: 500 });
          } else {
            openPopup();
            pinned = true;
          }
          live.current.onSelect?.({ id, event: picked });
        });

        markersOnScreen.current.set(markerId, marker);

        // Punkt ohne Anzeige-Felder sichtbar geworden → für den nächsten
        // Hydration-Batch vormerken (nur Snapshot-Kurz-IDs, 12 Hex —
        // volle Events aus dem Batch-Fallback haben title gesetzt).
        if (event.title == null && HYDRATE_ID_RE.test(id)) {
          hydrateQueueRef.current.add(id);
          scheduleHydration();
        }
      }

      // Remove markers no longer visible.
      // CRITICAL: artist markers live in a stable unclustered source and must
      // NOT be removed just because querySourceFeatures returned transient
      // partial/empty results during a render transient (hover scale anim,
      // tile reload, style change). If they were removed here, the next
      // render-frame recreated them at the default (0,0) of the map container
      // for one paint → ghost bubble over the sidebar. Artist markers are
      // torn down only when the artist-id set itself changes (handled below).
      const currentUnclusteredIds = unclusteredIdsRef.current;
      markersOnScreen.current.forEach((marker, markerId) => {
        if (newMarkerIds.has(markerId)) return;
        // Extract event id from `marker-${eventId}`
        const eventId = markerId.slice('marker-'.length);
        if (currentUnclusteredIds.has(eventId)) return; // still a valid artist/boosted marker → keep
        marker.remove();
        markersOnScreen.current.delete(markerId);
        changed = true;
      });
      if (changed) refreshMarkers();
    };

    // Update markers on map move/zoom — throttled for performance
    let renderTimer: ReturnType<typeof requestAnimationFrame> | null = null;
    const throttledUpdate = () => {
      if (renderTimer) return;
      renderTimer = requestAnimationFrame(() => {
        renderTimer = null;
        try {
          const source = pointSource();
          if (!m.getSource(source) || !m.isSourceLoaded(source)) return;
          updateMarkers();
        } catch { /* style change in progress */ }
      });
    };
    m.on('render', throttledUpdate);
    m.on('moveend', refreshMarkers);

    // Initial render
    m.once('idle', updateMarkers);

    return () => {
      m.off('render', throttledUpdate);
      m.off('moveend', refreshMarkers);
      if (renderTimer) cancelAnimationFrame(renderTimer);
      if (hydrateTimerRef.current != null) {
        window.clearTimeout(hydrateTimerRef.current);
        hydrateTimerRef.current = null;
      }
    };
  // Note: bundesland NOT in deps — events are already filtered client-side.
  // Bundesland switch only triggers flyTo + overlay (separate useEffect).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events, mapReady, buildGeoJSON, createPopupHTML, boostedEventIds, artistEventIds]);

  // Fly to coords from landing page search or in-app gemeinde select
  const lastFlyTo = useRef<string | null>(null);
  useEffect(() => {
    if (!map.current || !mapReady || !flyToCoords) return;
    const key = `${flyToCoords.lat},${flyToCoords.lng},${flyToCoords.zoom}`;
    if (lastFlyTo.current === key) return; // Already flew here

    // ─── Don't auto-fly when we're already there ───────────────────
    // Bug we're guarding against: the URL-state writeback in
    // `moveend → replaceState` can — depending on Next.js's
    // useSearchParams reactivity — round-trip into a new
    // `flyToCoords` prop reference that holds the very coords the
    // user just panned to. Without this distance check, that re-emit
    // would trigger the `else` branch below, fly with `pitch: 45`
    // for 2 seconds, and yank the camera mid-interaction. The user
    // experience: "Kamera bewegt sich von alleine, Winkel ändert
    // sich schlagartig". Skipping the fly when we're already at the
    // target eliminates the surprise without breaking explicit
    // user-driven dynamicFlyTo (sidebar click, search) which always
    // jumps to a clearly different position.
    const c = map.current.getCenter();
    const z = map.current.getZoom();
    const closeEnough =
      Math.abs(c.lat - flyToCoords.lat) < 0.01 &&
      Math.abs(c.lng - flyToCoords.lng) < 0.01 &&
      Math.abs(z - flyToCoords.zoom) < 0.5;
    if (closeEnough) {
      lastFlyTo.current = key;
      return;
    }

    const isFirstFlyTo = lastFlyTo.current === null;
    lastFlyTo.current = key;
    if (isFirstFlyTo) {
      // First mount with URL-restored coords (user pressed Back from
      // an event detail page). Use jumpTo for an INSTANT restore — a
      // 2s flyTo here would feel exactly like the page is "loading
      // from scratch".
      map.current.jumpTo({
        center: [flyToCoords.lng, flyToCoords.lat],
        zoom: flyToCoords.zoom,
      });
    } else {
      // Explicit user-driven dynamicFlyTo (sidebar click, search) —
      // legitimate animation since the user just asked for a focal
      // change. The closeEnough guard above already filtered out the
      // "same position re-emit" case.
      setTimeout(() => {
        map.current?.flyTo({
          center: [flyToCoords.lng, flyToCoords.lat],
          zoom: flyToCoords.zoom,
          pitch: 45,
          duration: 2000,
        });
      }, 800);
    }
  }, [mapReady, flyToCoords]);

  // Zeile unter der Maus und Auswahl schwarz zeigen; die Auswahl rückt vor.
  useEffect(() => {
    markersOnScreen.current.forEach((marker, id) => {
      const eventId = id.slice('marker-'.length);
      const body = marker.getElement().firstElementChild;
      body?.classList.toggle('is-hovered', eventId === hoveredEventId);
      body?.classList.toggle('is-selected', eventId === selectedEventId);
    });
  }, [hoveredEventId, selectedEventId, events]);
  useEffect(() => { refreshMarkersRef.current(); }, [selectedEventId, showDates]);

  // ============ PLANNED EVENTS MARKERS ============
  const { user, isGod, profile } = useAuth();
  const supabase = createClient();
  const plannedMarkers = useRef<Map<string, mapboxgl.Marker>>(new Map());
  const [plannedEvents, setPlannedEvents] = useState<PlannedEventMarker[]>([]);
  const [godFilterUser, setGodFilterUser] = useState('');
  const [godFilterResults, setGodFilterResults] = useState<{ id: string; first_name: string; last_name: string }[]>([]);
  const [godSelectedUserId, setGodSelectedUserId] = useState<string | null>(null);

  // Fetch planned events for the user (and friends)
  useEffect(() => {
    if (!user) return;

    const fetchPlanned = async () => {
      // Get groups where user is a member and event has location
      const { data: memberships } = await supabase
        .from('group_members')
        .select('group_id')
        .eq('user_id', user.id);

      if (!memberships || memberships.length === 0) {
        setPlannedEvents([]);
        return;
      }

      const groupIds = memberships.map((m: { group_id: string }) => m.group_id);

      const { data: groups } = await supabase
        .from('groups')
        .select('id, name, event_date, location_name, location_lat, location_lng, created_by')
        .in('id', groupIds)
        .not('location_lat', 'is', null)
        .not('location_lng', 'is', null);

      if (!groups) {
        setPlannedEvents([]);
        return;
      }

      // Get creator names
      const creatorIds = [...new Set(groups.map((g: any) => g.created_by))];
      const { data: creators } = await supabase
        .from('profiles')
        .select('id, first_name, last_name')
        .in('id', creatorIds);

      const creatorMap = new Map((creators || []).map((c: any) => [c.id, `${c.first_name} ${c.last_name}`]));

      setPlannedEvents(groups.map((g: any) => ({
        id: g.id,
        name: g.name,
        event_date: g.event_date,
        location_name: g.location_name,
        location_lat: g.location_lat,
        location_lng: g.location_lng,
        is_own: g.created_by === user.id,
        creator_name: creatorMap.get(g.created_by) || '',
      })));
    };

    fetchPlanned();
  }, [user, supabase]);

  // God-role: filter user events
  useEffect(() => {
    if (!isGod || !godFilterUser.trim()) {
      setGodFilterResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      const { data } = await supabase
        .from('profiles')
        .select('id, first_name, last_name')
        .or(`first_name.ilike.%${godFilterUser}%,last_name.ilike.%${godFilterUser}%`)
        .limit(5);
      setGodFilterResults(data || []);
    }, 300);
    return () => clearTimeout(timer);
  }, [isGod, godFilterUser, supabase]);

  // God-role: fetch selected user's events
  const [godPlannedEvents, setGodPlannedEvents] = useState<PlannedEventMarker[]>([]);
  useEffect(() => {
    if (!godSelectedUserId) {
      setGodPlannedEvents([]);
      return;
    }
    const fetchGodEvents = async () => {
      const { data: groups } = await supabase
        .from('groups')
        .select('id, name, event_date, location_name, location_lat, location_lng, created_by')
        .eq('created_by', godSelectedUserId)
        .not('location_lat', 'is', null)
        .not('location_lng', 'is', null);

      setGodPlannedEvents((groups || []).map((g: any) => ({
        id: g.id,
        name: g.name,
        event_date: g.event_date,
        location_name: g.location_name,
        location_lat: g.location_lat,
        location_lng: g.location_lng,
        is_own: false,
        creator_name: '',
      })));
    };
    fetchGodEvents();
  }, [godSelectedUserId, supabase]);

  // Render planned event markers
  useEffect(() => {
    if (!map.current || !mapReady) return;
    const m = map.current;

    // Clear old planned markers
    plannedMarkers.current.forEach(marker => marker.remove());
    plannedMarkers.current.clear();

    const allPlanned = [...plannedEvents, ...godPlannedEvents];

    for (const pe of allPlanned) {
      // Outer wrapper — Mapbox controls its transform, so we don't touch it
      const el = document.createElement('div');
      el.style.cssText = 'cursor:pointer;';
      // Inner visual element — safe to animate without conflicting with Mapbox positioning
      const inner = document.createElement('div');
      const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      inner.style.cssText = `width:40px;height:40px;border-radius:50%;border:3px solid #fff;background:#0a0a0c;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 8px rgba(0,0,0,0.3);${prefersReducedMotion ? '' : 'transition:transform 0.2s ease-out;'}`;
      inner.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"/></svg>';
      el.appendChild(inner);
      if (!prefersReducedMotion) {
        el.onmouseenter = () => { inner.style.transform = 'scale(1.15)'; };
        el.onmouseleave = () => { inner.style.transform = 'scale(1)'; };
      }

      const dateStr = pe.event_date
        ? formatDateCompact(pe.event_date)
        : '';
      const prefix = pe.is_own ? 'Dein Event' : `${escapeHtml(pe.creator_name)}'s Event`;

      const popup = new mapboxgl.Popup({ offset: 25, closeButton: false, maxWidth: '220px' })
        .setHTML(`<div class="lt-plan-pop">
          <span>${prefix}</span>
          <strong>${escapeHtml(pe.name)}</strong>
          ${dateStr ? `<span>${dateStr}</span>` : ''}
          ${pe.location_name ? `<span>${escapeHtml(pe.location_name)}</span>` : ''}
          <a href="/groups/${pe.id}">Plan &ouml;ffnen</a>
        </div>`);

      const marker = new mapboxgl.Marker({ element: el })
        .setLngLat([pe.location_lng, pe.location_lat])
        .setPopup(popup)
        .addTo(m);

      el.addEventListener('click', () => marker.togglePopup());

      plannedMarkers.current.set(`planned-${pe.id}`, marker);
    }

    return () => {
      plannedMarkers.current.forEach(marker => marker.remove());
      plannedMarkers.current.clear();
    };
  }, [plannedEvents, godPlannedEvents, mapReady]);

  return (
    <div className="absolute inset-0">
      <div ref={mapContainer} className="h-full w-full" />

      {approxList && createPortal(
        <ApproxEventsList events={approxList.events} onClose={() => setApproxList(null)} />,
        approxList.container,
      )}

      {/* God-role filter */}
      {isGod && (
        <div className="absolute right-5 top-20 z-20">
          <div className="relative">
            <input
              type="text"
              value={godFilterUser}
              onChange={(e) => { setGodFilterUser(e.target.value); setGodSelectedUserId(null); }}
              placeholder="User-Events filtern..."
              className="px-3 py-2.5 rounded-lg bg-black/70 backdrop-blur-sm border border-purple-500/30 text-white text-xs placeholder-white/30 focus:outline-none focus:border-purple-500/60 transition-colors duration-200 w-48"
            />
            {godFilterResults.length > 0 && (
              <div className="absolute w-full mt-1 bg-[#111]/95 backdrop-blur-sm border border-white/10 rounded-lg overflow-hidden">
                {godFilterResults.map(u => (
                  <button
                    key={u.id}
                    onClick={() => {
                      setGodSelectedUserId(u.id);
                      setGodFilterUser(`${u.first_name} ${u.last_name}`);
                      setGodFilterResults([]);
                    }}
                    className="w-full px-3 py-2 text-left text-xs text-white/70 hover:bg-white/5 transition-colors"
                  >
                    {u.first_name} {u.last_name}
                  </button>
                ))}
              </div>
            )}
            {godSelectedUserId && (
              <button
                onClick={() => { setGodFilterUser(''); setGodSelectedUserId(null); setGodPlannedEvents([]); }}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-white/30 hover:text-white transition-colors"
              >
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            )}
          </div>
        </div>
      )}

      <button
        type="button"
        onClick={() => geolocateRef.current?.trigger()}
        aria-label={t('nearMe')}
        className="press-haptic absolute bottom-10 right-3 z-10 flex h-[46px] items-center gap-2 rounded-[11px] bg-white px-3.5 text-[15.5px] font-semibold text-[#0a0a0c] shadow-[0_2px_10px_rgba(0,0,0,0.25)] hover:bg-[#f1f1f2] md:bottom-auto md:right-5 md:top-5"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true"><path d="M21 3 3 10.5l7.5 3L13.5 21 21 3z"/></svg>
        <span className="hidden md:inline">{t('nearMe')}</span>
      </button>
    </div>
  );
}

export default EventMap;
