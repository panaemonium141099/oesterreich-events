/**
 * V4SoldoutBox: ausverkauft, der Knopf führt zu den ähnlichen Events. Der
 * Zustand kommt aus dem von Hand gesetzten Kennzeichen `ausverkauft`
 * (`src/lib/events/sold-out.ts`).
 *
 * `bookedOut`: Eintritt frei oder gegen Spende, dort gibt es Plätze statt
 * Tickets. Die Zeile sagt dann „Ausgebucht" statt „Ausverkauft".
 */

import { useTranslations } from 'next-intl';
import { StateText, V4ActionBox } from './V4ActionBox';
import { V4ShareButton } from './V4ShareButton';
import { BTN_OUTLINE } from './action-styles';

export function V4SoldoutBox({ bookedOut = false }: { bookedOut?: boolean }) {
  const t = useTranslations('EventDetail');
  return (
    <V4ActionBox
      state="soldout"
      lead={(
        <>
          <StateText kind="soldout">{bookedOut ? t('badgeBookedOut') : t('badgeSoldout')}</StateText>
          <p className="mt-2 mb-0 text-[17px] text-[var(--v4-ink-70)]">{bookedOut ? t('bookedOutHeadline') : t('soldoutHeadline')}</p>
        </>
      )}
      hint={t('soldoutSub')}
    >
      <a href="#similar-events" className={'inline-flex max-md:flex-1 ' + BTN_OUTLINE}>{t('similarEvents')}</a>
      <V4ShareButton/>
    </V4ActionBox>
  );
}
