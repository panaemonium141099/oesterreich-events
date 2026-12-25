/** V4FreeBox: Eintritt frei. Statt eines Kaufs führt die Zeile zum Plan. */

import { useTranslations } from 'next-intl';
import { hasFeature } from '@/lib/site/features';
import { V4PriceBlock } from './V4PriceBlock';
import { CommonActions, PlanButton, StateText, V4ActionBox } from './V4ActionBox';

// Pläne sind die Säule social; ohne sie bleibt Merken.
const CAN_PLAN = hasFeature('social');

interface V4FreeBoxProps {
  eventId: string;
  onPlanClick?: () => void;
  /** Google-Maps-Route, nur mit belegter Position. */
  mapsUrl?: string;
  /** Preistext der Quelle, z. B. „Spende erwünscht". */
  priceText?: string | null;
  priceMin?: number | null;
  priceMax?: number | null;
}

export function V4FreeBox({ eventId, onPlanClick, mapsUrl, priceText, priceMin, priceMax }: V4FreeBoxProps) {
  const t = useTranslations('EventDetail');
  return (
    <V4ActionBox
      state="free"
      lead={(
        <>
          <StateText kind="free">{t('badgeFree')}</StateText>
          <V4PriceBlock priceText={priceText} priceMin={priceMin} priceMax={priceMax} priceTier="gratis"/>
        </>
      )}
      hint={t('freeHint')}
    >
      {CAN_PLAN && <PlanButton primary hideOnPhone onPlanClick={onPlanClick} label={t('planEvening')}/>}
      <CommonActions eventId={eventId} mapsUrl={mapsUrl} savePrimary={!CAN_PLAN}/>
    </V4ActionBox>
  );
}
