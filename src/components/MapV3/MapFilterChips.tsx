'use client';

/** Aktive Filter der Karte als Knöpfe zum Entfernen, daneben der Weg zu allen Filtern. */

import type { Dispatch, SetStateAction } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import type { EventFilters } from '@/types/events';
import { SITE_REGIONS } from '@/lib/site/regions';
import { bundeslandDisplayName } from '@/lib/i18n/bundesland-names';
import { categoryLabel } from '@/lib/i18n/category-labels';
import { districtDisplayName } from '@/lib/districtsAT';
import { detectActivePreset } from './datePresets';
import { dayRange } from './dayRange';

interface Chip {
  key: string;
  label: string;
  remove: () => void;
}

interface MapFilterChipsProps {
  filters: EventFilters;
  setFilters: Dispatch<SetStateAction<EventFilters>>;
  bundeslandIds: string[];
  setBundeslandIds: (ids: string[]) => void;
  onOpenFilter: () => void;
}

/** „Bezirk Gmunden"; Städte mit eigenem Bezirk und Wiener Bezirke ohne Zusatz. */
export function districtLabel(t: (key: 'chipDistrict', values: { name: string }) => string, district: string): string {
  const name = districtDisplayName(district);
  return /\(stadt\)|^\d+\./i.test(district) ? name : t('chipDistrict', { name });
}

export function MapFilterChips({ filters, setFilters, bundeslandIds, setBundeslandIds, onOpenFilter }: MapFilterChipsProps) {
  const t = useTranslations('MapPage');
  const tCat = useTranslations('Categories');
  const locale = useLocale();
  const drop = (...keys: (keyof EventFilters)[]) => () =>
    setFilters((f) => ({ ...f, ...Object.fromEntries(keys.map((k) => [k, undefined])) }));

  const chips: Chip[] = [];
  const place = filters.area?.label ?? filters.bboxLabel;
  const districts = filters.districts?.length ? filters.districts : filters.district ? [filters.district] : [];
  const regions = bundeslandIds.filter((b) => b !== 'all');
  if (place) {
    // Der Ort hat sein Bundesland mitgebracht, es geht mit ihm.
    chips.push({ key: 'place', label: place, remove: () => { setBundeslandIds(['all']); drop('area', 'bbox', 'bboxLabel')(); } });
  } else if (districts.length > 0) {
    for (const d of districts) {
      chips.push({
        key: d,
        label: districtLabel(t, d),
        remove: () => setFilters((f) => ({ ...f, district: undefined, districts: districts.length > 1 ? districts.filter((x) => x !== d) : undefined })),
      });
    }
  } else {
    for (const id of regions) {
      const name = locale === 'de' ? SITE_REGIONS.find((r) => r.id === id)?.name ?? id : bundeslandDisplayName(id, locale);
      chips.push({ key: id, label: name, remove: () => setBundeslandIds(regions.length > 1 ? regions.filter((x) => x !== id) : ['all']) });
    }
  }
  if (filters.search?.trim()) chips.push({ key: 'search', label: t('scopeSearch', { term: filters.search.trim() }), remove: drop('search') });
  if (filters.tags?.length) chips.push({ key: 'tags', label: filters.topicLabel ?? filters.tags.join(', '), remove: drop('tags', 'topicLabel') });
  if (filters.dateFrom || filters.dateTo) {
    const preset = detectActivePreset(filters.dateFrom, filters.dateTo);
    const presetKey = preset && ({ jetzt: 'presetHeute', heute: 'presetHeute', morgen: 'presetMorgen', wochenende: 'presetWochenende', woche: 'presetWoche', custom: null } as const)[preset];
    chips.push({ key: 'date', label: presetKey ? t(presetKey) : dayRange(filters.dateFrom, filters.dateTo, locale, 'short'), remove: drop('dateFrom', 'dateTo') });
  }
  const categories = filters.categories?.length ? filters.categories : filters.category ? [filters.category] : [];
  for (const c of categories) {
    chips.push({ key: `c:${c}`, label: categoryLabel(tCat, c), remove: () => setFilters((f) => ({ ...f, category: undefined, categories: categories.length > 1 ? categories.filter((x) => x !== c) : undefined })) });
  }
  if (filters.familyFriendly) chips.push({ key: 'family', label: t('family'), remove: drop('familyFriendly') });
  if (filters.studentFriendly) chips.push({ key: 'students', label: t('students'), remove: drop('studentFriendly') });
  const tiers = filters.priceTiers?.length ? filters.priceTiers : filters.priceTier ? [filters.priceTier] : [];
  if (tiers.length > 0) {
    chips.push({ key: 'tier', label: tiers.map((x) => (x === 'gratis' ? t('freeEntry') : x[0].toUpperCase() + x.slice(1))).join(', '), remove: drop('priceTier', 'priceTiers') });
  }
  if (filters.priceMin != null || filters.priceMax != null) {
    const { priceMin: min, priceMax: max } = filters;
    chips.push({
      key: 'price',
      label: min != null && max != null ? `${min} bis ${max} €` : max != null ? t('priceUpTo', { price: max }) : t('priceFrom', { price: min! }),
      remove: drop('priceMin', 'priceMax'),
    });
  }

  const base = 'press-haptic inline-flex h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-[11px] px-3.5 text-[15px] font-semibold max-md:shadow-[0_2px_10px_rgba(0,0,0,0.25)] ';
  return (
    <div className="no-scrollbar flex gap-2 max-md:-mx-3 max-md:overflow-x-auto max-md:px-3 max-md:pb-3 md:flex-wrap">
      {chips.map((c) => (
        <button key={c.key} type="button" onClick={c.remove} aria-label={t('removeFilter', { name: c.label })} className={base + 'bg-[var(--v4-brand)] text-[#0a0a0c] hover:bg-[var(--v4-brand-soft)]'}>
          {c.label}
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><path d="M5 5l14 14M19 5 5 19"/></svg>
        </button>
      ))}
      <button type="button" onClick={onOpenFilter} aria-label={chips.length ? t('openFilterActive', { count: chips.length }) : t('openFilter')} className={base + 'max-md:order-first max-md:bg-white max-md:text-[#0a0a0c] md:border md:border-white/30 md:text-[var(--v4-ink)] md:hover:border-white/60'}>
        {t('filter')}
      </button>
    </div>
  );
}
