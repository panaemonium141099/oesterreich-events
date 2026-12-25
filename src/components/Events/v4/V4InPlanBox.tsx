/** V4InPlanBox: das Event steht schon im Plan. */

import { useTranslations } from 'next-intl';
import { StateText, V4ActionBox } from './V4ActionBox';
import { V4ShareButton } from './V4ShareButton';
import { BTN_OUTLINE, BTN_PRIMARY } from './action-styles';

export function V4InPlanBox({ onPlanClick }: { onPlanClick?: () => void }) {
  const t = useTranslations('EventDetail');
  const primary = 'hidden md:inline-flex ' + BTN_PRIMARY;
  return (
    <V4ActionBox state="inplan" lead={<StateText kind="inplan">{t('badgeInPlan')}</StateText>} hint={t('inPlanHeadline')}>
      {onPlanClick
        ? <button type="button" onClick={onPlanClick} data-track="plan_opened" className={primary}>{t('openPlan')}</button>
        : <a href="/saved" data-track="plan_opened" className={primary}>{t('openPlan')}</a>}
      <a href="/saved" data-track="plan_remove" className={'inline-flex max-md:flex-1 ' + BTN_OUTLINE}>{t('removeFromPlan')}</a>
      <V4ShareButton/>
    </V4ActionBox>
  );
}
