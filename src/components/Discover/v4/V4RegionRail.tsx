import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { CITY_HUB_LINKS, BUNDESLAND_HUB_LINKS } from '@/lib/hubs/hub-directory';
import { getSite } from '@/lib/site';

/**
 * Städte unter dem Regal „Nach Region": Wien und die fünf Stadt-Hubs als
 * Einstieg in die SEO-Hubs. Reine Links, bleibt im Client-Baum billig.
 */
export function V4RegionRail() {
  const t = useTranslations('Discover');
  const wien = BUNDESLAND_HUB_LINKS.find((h) => h.href === '/wien');
  // fn-31: andere Seiten bringen ihre Städte mit (lasstreffen.de die größten
  // Gemeinden); für lasstreffen.at bleibt die Reihe aus dem Hub-Verzeichnis.
  const hubs = getSite().cityChips ?? (wien ? [wien, ...CITY_HUB_LINKS] : CITY_HUB_LINKS);
  return (
    <nav aria-label={t('regionRailAria')} className="mt-4 flex flex-wrap gap-x-6 gap-y-1">
      {hubs.map((h) => (
        <Link key={h.href} href={h.href} className="press-haptic py-1.5 text-[15.5px] font-semibold text-[var(--v4-ink-70)] hover:text-[var(--v4-ink)]">
          {h.name}
        </Link>
      ))}
    </nav>
  );
}
