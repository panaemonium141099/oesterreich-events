/** V4DoorsaleBox: Tickets gibt es nur an der Abendkasse. */

import { useTranslations } from 'next-intl';
import { hasFeature } from '@/lib/site/features';
import { CommonActions, PlanButton, StateText, V4ActionBox } from './V4ActionBox';

// Pläne sind die Säule social; ohne sie bleibt Merken.
const CAN_PLAN = hasFeature('social');

interface V4DoorsaleBoxProps {
  eventId: string;
  /** Preistext der Quelle, kann ein ganzer Satz sein. */
  priceAtDoor?: string;
  onPlanClick?: () => void;
  mapsUrl?: string;
}

export function V4DoorsaleBox({ eventId, priceAtDoor, onPlanClick, mapsUrl }: V4DoorsaleBoxProps) {
  const t = useTranslations('EventDetail');
  return (
    <V4ActionBox
      state="doorsale"
      lead={(
        <>
          <StateText kind="doorsale">{t('badgeDoorsale')}</StateText>
          {priceAtDoor && (
            <p className="mt-2 mb-0 text-[17px] text-[var(--v4-ink-70)]">
              {t('atDoor')} <span className="font-semibold text-[var(--v4-ink)]">{priceAtDoor}</span>
            </p>
          )}
        </>
      )}
      hint={t('doorsaleHeadline')}
    >
      {CAN_PLAN && <PlanButton primary hideOnPhone onPlanClick={onPlanClick} label={t('planEvening')}/>}
      <CommonActions eventId={eventId} mapsUrl={mapsUrl} savePrimary={!CAN_PLAN}/>
    </V4ActionBox>
  );
}
