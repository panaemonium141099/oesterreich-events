/**
 * V4TicketBox: Handlungszeile, wenn es einen Ticketlink gibt.
 *
 * Varianten: `ticket`, `match` („Du folgst X") und `lineup` („X im Line-up").
 * Der Link öffnet einen neuen Tab, der Klick zählt für den Affiliate-Bericht
 * (`data-track="ticket_click"` samt Event und Anbieter).
 */

import { useTranslations } from 'next-intl';
import { hasFeature } from '@/lib/site/features';
import { V4Badge } from './V4Badge';
import { V4PriceBlock } from './V4PriceBlock';
import { CommonActions, PlanButton, V4ActionBox } from './V4ActionBox';
import { BTN_PRIMARY } from './action-styles';

// Pläne sind die Säule social; ohne sie bleibt Merken.
const CAN_PLAN = hasFeature('social');

export type V4TicketBoxVariant = 'ticket' | 'match' | 'lineup';

interface V4TicketBoxProps {
  eventId: string;
  provider: string;
  /** Kurzer Ab-Preis, z. B. „26,50 €". Fehlt er, schlüsselt der V4PriceBlock
   *  `priceText`/`priceMin`/`priceMax` auf; ein ganzer Preissatz eines
   *  Inserats gehört nie in die große Zeile. */
  priceFrom?: string;
  priceText?: string | null;
  priceMin?: number | null;
  priceMax?: number | null;
  ticketUrl: string;
  variant?: V4TicketBoxVariant;
  artistName?: string;
  onPlanClick?: () => void;
}

/** „Tickets bei Eventim"; lange Veranstalternamen passen nicht auf den Knopf. */
export function ticketLabel(t: (key: 'ticketsAt' | 'buyTickets', values?: { provider: string }) => string, provider: string): string {
  return provider.length <= 18 ? t('ticketsAt', { provider }) : t('buyTickets');
}

export function V4TicketBox({
  eventId, provider, priceFrom, priceText, priceMin, priceMax, ticketUrl,
  variant = 'ticket', artistName, onPlanClick,
}: V4TicketBoxProps) {
  const t = useTranslations('EventDetail');
  const badge = variant === 'ticket' || !artistName ? null
    : variant === 'match' ? t('badgeMatch', { artist: artistName }) : t('badgeLineup', { artist: artistName });
  return (
    <V4ActionBox
      state={variant}
      lead={(badge || !priceFrom) && (
        <>
          {badge && <V4Badge kind={variant}>{badge}</V4Badge>}
          {!priceFrom && <V4PriceBlock priceText={priceText} priceMin={priceMin} priceMax={priceMax}/>}
        </>
      )}
      hint={t('ticketHint', { provider })}
    >
      {/* Am Handy stehen Preis und Kauf-Knopf in der festen Leiste. */}
      {priceFrom && (
        <strong className="mr-3 hidden whitespace-nowrap text-[32px] font-bold leading-none tracking-[-0.03em] text-[var(--v4-ink)] md:block">
          <span>{t('from')}</span> <span>{priceFrom.replace(/^ab\s*/i, '')}</span>
        </strong>
      )}
      <a
        href={ticketUrl}
        target="_blank"
        rel="noopener noreferrer"
        data-track="ticket_click"
        data-track-id={eventId}
        data-track-provider={provider}
        className={'hidden md:inline-flex ' + BTN_PRIMARY}
      >
        {ticketLabel(t, provider)}
      </a>
      {CAN_PLAN && <PlanButton onPlanClick={onPlanClick} label={t('toPlan')}/>}
      <CommonActions eventId={eventId}/>
    </V4ActionBox>
  );
}
