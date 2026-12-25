'use client';

/**
 * V4EntdeckenTabs — segmented control switching between Liste and
 * Smart-Suche modes on /entdecken, on the brand-coloured head. Parent owns the current mode +
 * URL persistence; this atom is pure render.
 */

import { useTranslations } from 'next-intl';

export type V4EntdeckenMode = 'list' | 'smart';

interface V4EntdeckenTabsProps {
  current: V4EntdeckenMode;
  onChange: (next: V4EntdeckenMode) => void;
}

/** Stabile Mode-Keys; Anzeige-Labels kommen aus dem Discover-Namespace. */
const TABS: { key: V4EntdeckenMode; labelKey: 'tabList' | 'tabSmart' }[] = [
  { key: 'list',  labelKey: 'tabList' },
  { key: 'smart', labelKey: 'tabSmart' },
];

export function V4EntdeckenTabs({ current, onChange }: V4EntdeckenTabsProps) {
  const t = useTranslations('Discover');
  return (
    <div role="tablist" aria-label={t('tabsAria')} className="inline-flex h-[50px] items-stretch gap-1 rounded-[12px] bg-[rgba(10,10,12,0.12)] p-1">
      {TABS.map(tab => {
        const isActive = tab.key === current;
        return (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(tab.key)}
            className={
              'press-haptic whitespace-nowrap rounded-[9px] px-3 md:px-3.5 text-[15px] font-semibold transition-colors ' +
              (isActive
                ? 'bg-[#0a0a0c] text-white'
                : 'text-[#0a0a0c] hover:bg-[rgba(10,10,12,0.1)]')
            }
          >
            {t(tab.labelKey)}
          </button>
        );
      })}
    </div>
  );
}
