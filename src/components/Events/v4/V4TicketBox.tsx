/**
 * V4TicketBox — side-box on event detail when an online ticket exists.
 *
 * Three visual variants:
 *   • ticket   (default)  — sand top-stripe, "Tickets verfügbar" badge
 *   • match               — gold stripe, "Du folgst <artist>" badge
 *   • lineup               — gold stripe, "<artist> im Line-up" badge
 *
 * All three share the same body: provider line, price block, primary CTA
 * ("Tickets sichern"), three secondary actions (Zum Plan / Merken / Teilen),
 * and the two brief-approved trust-copy strings at the bottom.
 *
 * Pure RSC. Ticket links open in a new tab with `rel="noopener noreferrer"`
 * — never lose the user to a partner shop in their main tab.
 */

import { useTranslations } from 'next-intl';
import { V4Badge } from './V4Badge';
import { V4SaveButton } from './V4SaveButton';
import { hasFeature } from '@/lib/site/features';
import { V4PriceBlock } from './V4PriceBlock';

// „Abend planen“ gehört zu den Plänen (Säule social); ohne sie bleibt Merken.
const CAN_PLAN = hasFeature('social');

export type V4TicketBoxVariant = 'ticket' | 'match' | 'lineup';

interface V4TicketBoxProps {
  /** Required for the Merken-toggle to write into saved_events. */
  eventId: string;
  provider: string;
  /**
   * Kurzer Ab-Preis fuer die grosse Zeile, z. B. "€ 12". NUR setzen, wenn
   * ein numerischer Preis vorliegt. Fehlt er, rendert die Box stattdessen
   * den aufgeschluesselten V4PriceBlock aus `priceText`/`priceMin`/`priceMax`.
   *
   * Frueher war das Feld Pflicht und die Route reichte ersatzweise das
   * ganze `price_text` durch — bei einem Inserat war das ein 120 Zeichen
   * langer Satz ("Abendkassa regulaer: EUR 12 - Early Bird / ...") in
   * 28px fett. Unlesbar.
   */
  priceFrom?: string;
  /** Rohpreis-Angaben fuer den Fall, dass `priceFrom` fehlt. */
  priceText?: string | null;
  priceMin?: number | null;
  priceMax?: number | null;
  ticketUrl: string;
  variant?: V4TicketBoxVariant;
  /** Required for `match`/`lineup` to personalise the badge label. */
  artistName?: string;
  onPlanClick?: () => void;
}

const STRIPE_COLOR: Record<V4TicketBoxVariant, string> = {
  ticket: 'var(--v4-ticket)',
  match:  'var(--v4-match)',
  lineup: 'var(--v4-match)',
};

const BORDER_COLOR: Record<V4TicketBoxVariant, string> = {
  ticket: 'rgba(212,184,150,0.34)',
  match:  'rgba(245,185,66,0.34)',
  lineup: 'rgba(245,185,66,0.34)',
};

export function V4TicketBox({
  eventId, provider, priceFrom, priceText, priceMin, priceMax, ticketUrl,
  variant = 'ticket', artistName, onPlanClick,
}: V4TicketBoxProps) {
  const t = useTranslations('EventDetail');
  const badgeKind = variant === 'ticket' ? 'ticket' : variant;
  // Message-basierte Fassung der früheren badgeLabel()-Logik — die
  // deutschen Werte sind byte-identisch zu den alten Template-Strings.
  const badgeLabel =
    variant === 'match' && artistName ? t('badgeMatch', { artist: artistName })
    : variant === 'lineup' && artistName ? t('badgeLineup', { artist: artistName })
    : t('badgeTicket');
  return (
    <div
      data-v4-side-box={variant}
      className="rounded-[18px] overflow-hidden bg-[var(--v4-surface-elevated)]"
      style={{ border: `1px solid ${BORDER_COLOR[variant]}`, boxShadow: '0 6px 28px rgba(0,0,0,0.40)' }}
    >
      <div className="h-[3px]" style={{ background: STRIPE_COLOR[variant] }}/>
      <div className="p-[20px_22px_22px]">
        <V4Badge kind={badgeKind}>{badgeLabel}</V4Badge>

        <p className="mt-3.5 mb-1 text-[12px] font-medium text-[var(--v4-ink-70)]">
          {provider ? t('providerLine', { name: provider }) : t('providerFallback')}
        </p>

        {priceFrom ? (
          <div className="flex items-baseline gap-2.5 mb-4">
            <span className="text-[11px] uppercase tracking-[0.16em] font-semibold text-[var(--v4-ink-50)]">{t('from')}</span>
            <span className="text-[28px] font-bold tracking-[-0.025em] text-[var(--v4-ink)]">{priceFrom.replace(/^ab\s*/i, '')}</span>
            <span className="text-[12px] text-[var(--v4-ink-50)] ml-1">{t('perPerson')}</span>
          </div>
        ) : (
          // Kein numerischer Ab-Preis: die volle Staffelung aufschluesseln
          // statt sie zu verschweigen. Derselbe Block wie in der UnknownBox.
          <div className="mb-4">
            <V4PriceBlock priceText={priceText} priceMin={priceMin} priceMax={priceMax} />
          </div>
        )}

        <a
          href={ticketUrl}
          target="_blank"
          rel="noopener noreferrer"
          data-track="ticket_click"
          data-track-id={eventId}
          data-track-provider={provider}
          className="press-haptic flex items-center justify-center gap-2 w-full px-5 py-3 rounded-full bg-[var(--v4-ticket)] text-[#1a1208] text-sm font-semibold"
        >
          {t('buyTickets')}
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>
        </a>

        <div className="mt-2.5 flex gap-2">
          {!CAN_PLAN ? null : onPlanClick ? (
            <button
              type="button"
              onClick={onPlanClick}
              className="press-haptic flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-full border border-[var(--v4-hairline-3)] text-[12.5px] font-semibold text-[var(--v4-ink)]"
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
              {t('toPlan')}
            </button>
          ) : (
            <a href="/saved" className="press-haptic flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-full border border-[var(--v4-hairline-3)] text-[12.5px] font-semibold text-[var(--v4-ink)]">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
              {t('toPlan')}
            </a>
          )}
          <V4SaveButton eventId={eventId} withLabel={!CAN_PLAN} fillRow={!CAN_PLAN} />
          <a href="#share" className="press-haptic inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-full border border-[var(--v4-hairline-3)] text-[12.5px] font-semibold text-[var(--v4-ink)]" aria-label={t('share')}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>
          </a>
        </div>

        <div className="mt-4 pt-3.5 border-t border-[var(--v4-hairline-1)] flex flex-col gap-1.5">
          <p className="text-[11.5px] leading-[1.5] text-[var(--v4-ink-50)] flex items-start gap-2">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="var(--v4-go)" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{flexShrink:0,marginTop:2}}><polyline points="20 6 9 17 4 12"/></svg>
            <span>{t('trustExternal')}</span>
          </p>
          <p className="text-[11.5px] leading-[1.5] text-[var(--v4-ink-50)] flex items-start gap-2">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="var(--v4-go)" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{flexShrink:0,marginTop:2}}><polyline points="20 6 9 17 4 12"/></svg>
            <span>{t('trustRedirect')}</span>
          </p>
        </div>
      </div>
    </div>
  );
}
