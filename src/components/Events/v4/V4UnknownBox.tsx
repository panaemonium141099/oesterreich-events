/** V4UnknownBox: kein Ticketshop bekannt, weder gratis noch Abendkasse. */

import { useTranslations } from 'next-intl';
import { hasFeature } from '@/lib/site/features';
import { V4PriceBlock, priceBlockItems } from './V4PriceBlock';
import { CommonActions, PlanButton, V4ActionBox } from './V4ActionBox';

// Pläne sind die Säule social; ohne sie bleibt Merken.
const CAN_PLAN = hasFeature('social');

interface V4UnknownBoxProps {
  eventId: string;
  onPlanClick?: () => void;
  /** Google-Maps-Route, nur mit belegter Position. */
  mapsUrl?: string;
  priceText?: string | null;
  priceMin?: number | null;
  priceMax?: number | null;
  priceTier?: 'gratis' | 'günstig' | 'mittel' | 'premium' | 'unbekannt' | null;
}

export function V4UnknownBox({ eventId, onPlanClick, mapsUrl, ...price }: V4UnknownBoxProps) {
  const t = useTranslations('EventDetail');
  const hasPrice = priceBlockItems(price, { admission: '', from: '' }).length > 0;
  return (
    <V4ActionBox
      state="unknown"
      lead={hasPrice && <V4PriceBlock {...price}/>}
      hint={<span data-v4-badge data-kind="unknown">{t('unknownHint')}</span>}
    >
      {CAN_PLAN && <PlanButton primary onPlanClick={onPlanClick} label={t('planEvening')}/>}
      <CommonActions eventId={eventId} mapsUrl={mapsUrl} savePrimary={!CAN_PLAN}/>
    </V4ActionBox>
  );
}
