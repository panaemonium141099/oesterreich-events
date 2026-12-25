'use client';

/**
 * Suchfeld der Karte: Ort oder Event, mit Vorschlägen. Orte und Regionen
 * werden zum Bereich (Umrandung), alles andere sucht als Text. Die Filter
 * stehen darunter in MapFilterChips.
 */
import { useState, useEffect, useRef, useCallback } from 'react';
import { useTranslations } from 'next-intl';
import { createPortal } from 'react-dom';
import { T } from './tokens';
import type { EventFilters } from '@/types/events';
import type { Bundesland } from '@/lib/bundeslaender';
import { resolveSearchIntent } from '@/lib/search-intent';
import { trackEvent } from '@/lib/analytics';

interface Gemeinde {
  n: string;
  b: string;
  i: string;
  p: string;
  lat: number;
  lng: number;
}

interface EventSuggestion {
  id: string;
  title: string;
  category?: string;
  location_name?: string;
}

interface MapTopBarProps {
  filters: EventFilters;
  onFiltersChange: (f: EventFilters) => void;
  bundesland: Bundesland;
  onGemeindeSelect?: (g: { name: string; bundeslandId: string; lat: number; lng: number; postalCode?: string }) => void;
  /** Apply a structured filter intent — Enter without a suggestion click
   *  routes through here when the typed text matches a Bundesland/Bezirk
   *  (so "wien" + Enter behaves like clicking the Wien chip, not like an
   *  ILIKE on title/location). Optional; if absent, falls back to a plain
   *  search update via onFiltersChange. */
  onBundeslandFilter?: (bundeslandId: string) => void;
  onDistrictFilter?: (bundeslandId: string, district: string) => void;
  /** Keyword search — clears the active scope (bundesland/district/bbox)
   *  and sets filters.search. Without this, a previous Wien-scope would
   *  silently narrow the new "kirtag" query to Wien-only kirtage. */
  onKeywordSearch?: (q: string) => void;
}

export function MapTopBar({
  filters,
  onFiltersChange,
  bundesland,
  onGemeindeSelect,
  onBundeslandFilter,
  onDistrictFilter,
  onKeywordSearch,
}: MapTopBarProps) {
  const t = useTranslations('MapPage');
  const [searchValue, setSearchValue] = useState(filters.search || '');
  const [searchFocused, setSearchFocused] = useState(false);
  const [gemeinden, setGemeinden] = useState<Gemeinde[]>([]);
  const [suggestions, setSuggestions] = useState<Gemeinde[]>([]);
  const [eventSuggestions, setEventSuggestions] = useState<EventSuggestion[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  const inputWrapRef = useRef<HTMLDivElement>(null);
  const eventFetchRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const isUserTypingRef = useRef(false);

  // Keep searchValue in sync when filters.search changes externally (URL nav, reset)
  useEffect(() => {
    if (!searchFocused) setSearchValue(filters.search || '');
  }, [filters.search, searchFocused]);

  // Lazy-load gemeinden on first focus (saves ~300KB on mobile cold-start)
  const loadGemeinden = useCallback(async () => {
    if (gemeinden.length > 0) return;
    try {
      const res = await fetch('/gemeinden.json');
      const data = await res.json();
      setGemeinden(data);
    } catch {
      /* swallow */
    }
  }, [gemeinden.length]);

  // Debounced suggestion fetcher — gemeinde + event titles
  useEffect(() => {
    const q = searchValue.trim();
    if (q.length < 2) {
      setSuggestions([]);
      setEventSuggestions([]);
      return;
    }

    // Local gemeinde match — instant
    const lower = q.toLowerCase();
    const matches = gemeinden
      .filter((g) => g.n.toLowerCase().includes(lower) || g.p.startsWith(lower))
      .sort((a, b) => {
        const aStarts = a.n.toLowerCase().startsWith(lower) ? 0 : 1;
        const bStarts = b.n.toLowerCase().startsWith(lower) ? 0 : 1;
        if (aStarts !== bStarts) return aStarts - bStarts;
        return a.n.localeCompare(b.n);
      })
      .slice(0, 8);
    setSuggestions(matches);

    // Remote event-title match — debounced. Pass through the active
    // bundesland scope so suggestions are filtered to events the user
    // would actually see after clicking. Without this, a Wien-scoped
    // user could see a suggestion for a Steiermark event ("Seniorenkirtag"),
    // click it, and land on "0 Events" because the bundesland filter
    // blocks it. Date range too — past events shouldn't be suggested,
    // but the API already handles start_date >= today by default.
    if (eventFetchRef.current) clearTimeout(eventFetchRef.current);
    eventFetchRef.current = setTimeout(async () => {
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      try {
        const params = new URLSearchParams({
          search: q,
          limit: '5',
          sort: 'score',
          suggest: 'true',
        });
        if (bundesland && bundesland.id !== 'all') {
          params.set('bundesland', bundesland.id);
        }
        if (filters.districts && filters.districts.length > 0) {
          params.set('districts', filters.districts.join(','));
        } else if (filters.district) {
          params.set('district', filters.district);
        }
        if (filters.categories && filters.categories.length > 0) {
          params.set('categories', filters.categories.join(','));
        } else if (filters.category) {
          params.set('category', filters.category);
        }
        if (filters.dateFrom) params.set('dateFrom', filters.dateFrom);
        if (filters.dateTo) params.set('dateTo', filters.dateTo);
        // Default cache → Edge-Cache greift (s-maxage=60). AbortController
        // oben canceled stale Requests.
        const res = await fetch(`/api/events?${params.toString()}`, {
          signal: ctrl.signal,
        });
        if (!res.ok) return;
        const data = await res.json();
        setEventSuggestions((data.events ?? []).slice(0, 5));
      } catch (err) {
        if ((err as Error).name !== 'AbortError') setEventSuggestions([]);
      }
    }, 250);

    return () => {
      if (eventFetchRef.current) clearTimeout(eventFetchRef.current);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchValue, gemeinden, bundesland.id, filters.district, filters.districts, filters.category, filters.categories, filters.dateFrom, filters.dateTo]);

  const totalSuggestions = suggestions.length + eventSuggestions.length;

  const closeSuggestions = () => {
    isUserTypingRef.current = false;
    setShowSuggestions(false);
    setSelectedIndex(-1);
  };

  const handleSelectGemeinde = (g: Gemeinde) => {
    closeSuggestions();
    setSearchValue(''); // der Ort steht danach als Filter unter dem Feld
    inputRef.current?.blur(); // Tastatur am Handy zu
    // Note: we DO NOT set filters.search here. The parent's
    // onGemeindeSelect computes a bbox around (lat,lng) and applies it
    // as the geo filter. ILIKE-substring on a city name would silently
    // drop ~half of that city's events (e.g. "Konzert im Stadtsaal"
    // doesn't contain "Wien" but is in Wien).
    onGemeindeSelect?.({ name: g.n, bundeslandId: g.i, lat: g.lat, lng: g.lng, postalCode: g.p });
    trackEvent('search', { query: g.n, kind: 'gemeinde' });
  };

  const handleSelectEvent = (ev: EventSuggestion) => {
    closeSuggestions();
    setSearchValue(ev.title);
    onFiltersChange({ ...filters, search: ev.title });
    trackEvent('search', { query: ev.title, kind: 'event' });
  };

  const handleSubmitSearch = () => {
    closeSuggestions();
    const q = searchValue.trim();
    if (!q) {
      onFiltersChange({ ...filters, search: undefined });
      return;
    }
    // Structured-intent resolution mirrors the landing-page Hero: typing
    // "wien" + Enter sets bundeslands=wien instead of ILIKE'ing on the
    // string "wien" (which misses every event whose title isn't "Wien").
    const intent = resolveSearchIntent(q, gemeinden);
    switch (intent.kind) {
      case 'bundesland':
        if (onBundeslandFilter) {
          // Single source of truth — the parent handler clears search,
          // districts, bbox in one go. A second onFiltersChange here
          // would re-introduce the stale `filters` snapshot (districts
          // from a previous query) because spread reads the prop value
          // not the just-set state. That's how "wien" + Enter ended up
          // headline=Graz on a previously narrowed view.
          setSearchValue('');
          onBundeslandFilter(intent.bundeslandId);
          trackEvent('search', { query: q, kind: 'bundesland' });
          return;
        }
        break;
      case 'district':
        if (onDistrictFilter) {
          setSearchValue('');
          onDistrictFilter(intent.bundeslandId, intent.district);
          trackEvent('search', { query: q, kind: 'district' });
          return;
        }
        break;
      case 'gemeinde':
        if (onGemeindeSelect) {
          setSearchValue('');
          onGemeindeSelect({
            name: intent.name,
            bundeslandId: intent.bundeslandId,
            lat: intent.lat,
            lng: intent.lng,
            postalCode: intent.postalCode,
          });
          trackEvent('search', { query: q, kind: 'gemeinde' });
          return;
        }
        break;
      case 'fallback':
      default:
        break;
    }
    // No match → ILIKE keyword fallback. Hand off to the parent so the
    // active bundesland/district/bbox scope can be reset — searching
    // "kirtag" while a stale Wien scope sits in state would otherwise
    // narrow to Wien-only kirtage instead of all-of-Austria.
    if (onKeywordSearch) {
      onKeywordSearch(q);
    } else {
      onFiltersChange({ ...filters, search: q });
    }
    trackEvent('search', { query: q, kind: 'free' });
  };

  const handleKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((p) => Math.min(p + 1, totalSuggestions - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((p) => Math.max(p - 1, -1));
    } else if (e.key === 'Enter') {
      if (selectedIndex >= 0 && selectedIndex < eventSuggestions.length) {
        handleSelectEvent(eventSuggestions[selectedIndex]);
      } else if (selectedIndex >= eventSuggestions.length && suggestions[selectedIndex - eventSuggestions.length]) {
        handleSelectGemeinde(suggestions[selectedIndex - eventSuggestions.length]);
      } else {
        handleSubmitSearch();
      }
    } else if (e.key === 'Escape') {
      closeSuggestions();
    }
  };

  // Outside-click closes the dropdown without losing the typed query.
  // The dropdown lives in a React portal (outside inputWrapRef) so we
  // additionally allow clicks on the portal itself; otherwise mousedown
  // on a suggestion would close the dropdown before its click handler
  // fires and onSelectGemeinde would never run.
  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      const insideInput = inputWrapRef.current?.contains(target);
      const insideDropdown = !!target.closest?.('[data-mv3-suggestions]');
      if (!insideInput && !insideDropdown) {
        closeSuggestions();
        setSearchFocused(false);
      }
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  return (
    <div ref={inputWrapRef} className="flex h-[52px] items-center gap-2.5 rounded-[11px] bg-white pl-4 pr-2 text-[#0a0a0c] max-md:shadow-[0_2px_10px_rgba(0,0,0,0.25)] focus-within:ring-[3px] focus-within:ring-[var(--v4-brand)]">
      <SearchIcon size={18} color="#5a5a60" />
      <input
        ref={inputRef}
        type="text"
        value={searchValue}
        placeholder={t('searchHint')}
        aria-label={t('searchHint')}
        autoComplete="off"
        onFocus={() => {
          setSearchFocused(true);
          loadGemeinden();
          if (searchValue.length >= 2) setShowSuggestions(true);
        }}
        onChange={(e) => {
          isUserTypingRef.current = true;
          setSearchValue(e.target.value);
          setShowSuggestions(e.target.value.trim().length >= 2);
        }}
        onKeyDown={handleKey}
        // 16px: iOS zoomt bei kleinerer Schrift beim Fokus hinein.
        className="h-full min-w-0 flex-1 border-0 bg-transparent text-[16px] text-[#0a0a0c] outline-none placeholder:text-[#5a5a60]"
      />
      {searchValue && (
        <button
          type="button"
          onClick={() => {
            setSearchValue('');
            onFiltersChange({ ...filters, search: undefined });
            inputRef.current?.focus();
          }}
          aria-label={t('clearSearch')}
          className="press-haptic flex h-10 w-10 shrink-0 items-center justify-center rounded-[9px] hover:bg-black/5"
        >
          <CloseIcon size={15} color="#0a0a0c" />
        </button>
      )}
      {showSuggestions && totalSuggestions > 0 && typeof document !== 'undefined' && (
        <SuggestionsDropdown
          eventSuggestions={eventSuggestions}
          gemeindeSuggestions={suggestions}
          selectedIndex={selectedIndex}
          onSelectEvent={handleSelectEvent}
          onSelectGemeinde={handleSelectGemeinde}
          onHover={setSelectedIndex}
          anchor={inputWrapRef}
        />
      )}
    </div>
  );
}

/* ─── Suggestions dropdown ─────────────────────────────────────────────── */

interface SuggestionsDropdownProps {
  eventSuggestions: EventSuggestion[];
  gemeindeSuggestions: Gemeinde[];
  selectedIndex: number;
  onSelectEvent: (ev: EventSuggestion) => void;
  onSelectGemeinde: (g: Gemeinde) => void;
  onHover: (i: number) => void;
  anchor: React.RefObject<HTMLDivElement | null>;
}

function SuggestionsDropdown({
  eventSuggestions,
  gemeindeSuggestions,
  selectedIndex,
  onSelectEvent,
  onSelectGemeinde,
  onHover,
  anchor,
}: SuggestionsDropdownProps) {
  const t = useTranslations('MapPage');
  const [pos, setPos] = useState({ top: 0, left: 0, width: 0 });

  useEffect(() => {
    const update = () => {
      if (!anchor.current) return;
      const r = anchor.current.getBoundingClientRect();
      setPos({ top: r.bottom + 6, left: r.left, width: Math.max(r.width, 320) });
    };
    update();
    window.addEventListener('scroll', update, true);
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update, true);
      window.removeEventListener('resize', update);
    };
  }, [anchor]);

  return createPortal(
    <div
      data-mv3-suggestions
      style={{
        position: 'fixed',
        top: pos.top,
        left: pos.left,
        width: pos.width,
        background: '#fff',
        border: `1px solid ${T.border}`,
        borderRadius: 11,
        boxShadow: T.shadowL,
        overflow: 'hidden',
        zIndex: 9999,
      }}
    >
      {eventSuggestions.length > 0 && (
        <>
          <div
            style={{
              padding: '12px 16px 4px',
              fontSize: 14,
              fontWeight: 700,
              color: T.ink,
            }}
          >
            {t('suggestEvents')}
          </div>
          {eventSuggestions.map((ev, i) => (
            <button
              key={ev.id}
              onClick={() => onSelectEvent(ev)}
              onMouseEnter={() => onHover(i)}
              style={{
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                padding: '11px 16px',
                background: i === selectedIndex ? T.panel : '#fff',
                border: 'none',
                cursor: 'pointer',
                textAlign: 'left',
                              }}
            >
              <SearchIcon size={14} color={T.ink40} />
              <span style={{ flex: 1, fontSize: 15.5, color: T.ink, fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {ev.title}
              </span>
              {ev.category && (
                <span style={{ fontSize: 13.5, color: '#5a5a60' }}>{ev.category}</span>
              )}
            </button>
          ))}
        </>
      )}

      {gemeindeSuggestions.length > 0 && (
        <>
          <div
            style={{
              padding: '12px 16px 4px',
              fontSize: 14,
              fontWeight: 700,
              color: T.ink,
            }}
          >
            {t('suggestPlaces')}
          </div>
          {gemeindeSuggestions.map((g, i) => {
            const flat = eventSuggestions.length + i;
            return (
              <button
                key={`${g.n}-${g.p}`}
                onClick={() => onSelectGemeinde(g)}
                onMouseEnter={() => onHover(flat)}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: '11px 16px',
                  background: flat === selectedIndex ? T.panel : '#fff',
                  border: 'none',
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                <PinIcon size={14} color={T.ink40} />
                <span style={{ fontSize: 15.5, color: T.ink, fontWeight: 500 }}>{g.n}</span>
                <span style={{ fontSize: 13.5, color: '#5a5a60' }}>{g.b}</span>
                <span style={{ marginLeft: 'auto', fontSize: 13.5, color: '#5a5a60' }}>{g.p}</span>
              </button>
            );
          })}
        </>
      )}
    </div>,
    document.body,
  );
}

/* ─── Inline icons (Lucide-style stroke; avoid extra dep) ─────────────── */

function SearchIcon({ size, color }: { size: number; color: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
      <circle cx="11" cy="11" r="7" />
      <line x1="21" y1="21" x2="16.5" y2="16.5" />
    </svg>
  );
}
function CloseIcon({ size, color }: { size: number; color: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </svg>
  );
}
function PinIcon({ size, color }: { size: number; color: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
      <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0z" />
      <circle cx="12" cy="10" r="3" />
    </svg>
  );
}
