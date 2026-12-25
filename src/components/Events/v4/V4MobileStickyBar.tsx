/**
 * V4MobileStickyBar — fixed bottom action bar on the event detail.
 *
 * Five state-variants compress the side-box message to a single
 * primary CTA + a short status tag. Rendered above V4TabBar (Phase 1)
 * by being lower in z-order; offset by 76px so the tab bar stays visible.
 *
 * The 'md:hidden' Tailwind class keeps it out of the desktop layout entirely.
 * When onPlanClick is provided, plan/open CTAs fire the callback instead of
 * navigating to /saved.
 */

import { useTranslations } from 'next-intl';
import type { V4EventState } from '@/lib/v4/derive-event-state';
import type { V4BadgeKind } from './V4Badge';
import { V4SaveButton } from './V4SaveButton';
import { ticketLabel } from './V4TicketBox';
import { BTN_OUTLINE, BTN_PRIMARY } from './action-styles';
import { hasFeature } from '@/lib/site/features';

// „Abend planen“ gehört zu den Plänen (Säule social); ohne sie bleibt Merken.
const CAN_PLAN = hasFeature('social');

interface V4MobileStickyBarProps {
  state: V4EventState;
  /** Fürs echte Merken (V4SaveButton) — die alten <a href="/saved">-Shortcuts
   *  speicherten nichts (Mobile-Audit 2026-07-15). */
  eventId?: string;
  provider?: string;
  priceFrom?: string;
  ticketUrl?: string;
  priceAtDoor?: string;
  onPlanClick?: () => void;
  /** Nur für state=soldout: „Ausgebucht" statt „Ausverkauft" (siehe V4SoldoutBox). */
  bookedOut?: boolean;
}

export function V4MobileStickyBar({ state, eventId, provider, priceFrom, ticketUrl, priceAtDoor, onPlanClick, bookedOut }: V4MobileStickyBarProps) {
  const t = useTranslations('EventDetail');
  return (
    <>
    {/* Platz am Ende, damit die Leiste nichts verdeckt. */}
    <div className="h-[76px] md:hidden" aria-hidden="true"/>
    <div
      data-v4-event-sticky={state}
      className="md:hidden fixed left-0 right-0 z-[22] flex items-center gap-3 px-4 py-3 border-t border-[var(--v4-hairline-2)] bg-[rgba(10,10,12,0.96)] backdrop-blur"
      // V4TabBar ist 81px hoch (76 überlappte 5px). Im Event-Sheet
      // (@modal, z-1100) liegt die Tab-Bar UNTER dem Overlay — dort setzt
      // EventSheet die Variable auf 0, sonst klebte die Leiste 82px über
      // dem Rand und der Text lief darunter durch (Mobile-Audit 2026-10-22).
      style={{ bottom: 'var(--v4-sticky-bottom, 82px)' }}
    >
      {state === 'ticket' || state === 'match' || state === 'lineup' ? (
        // Bedingung ist das ZIEL, nicht der Preis. Stand hier frueher auch
        // `priceFrom`, verschwand der Kauf-Button bei jedem Event ohne
        // numerischen Ab-Preis — also bei jedem Inserat, dessen Preis nur
        // als Text vorliegt. Die Preisspalte entfaellt dann einfach.
        provider && ticketUrl ? (
          <>
            {priceFrom && (
              <strong className="whitespace-nowrap text-[20px] font-bold tracking-[-0.03em] text-[var(--v4-ink)]">
                <span>{t('from')}</span> <span>{priceFrom.replace(/^ab\s*/i,'')}</span>
              </strong>
            )}
            <div className="flex-1"/>
            <a
              href={ticketUrl}
              target="_blank"
              rel="noopener noreferrer"
              data-track="ticket_click_mobile"
              className={'inline-flex ' + BTN_PRIMARY}
            >
              {ticketLabel(t, provider)}
            </a>
          </>
        ) : (
          <>
            <StickyState kind="unknown">{t('badgeNoTicket')}</StickyState>
            <div className="flex-1"/>
            {eventId
              ? <V4SaveButton eventId={eventId} variant="outline"/>
              : <a href="/saved" className={'inline-flex ' + BTN_OUTLINE}>{t('save')}</a>}
          </>
        )
      ) : state === 'free' ? (
        <>
          <StickyState kind="free">{t('badgeFree')}</StickyState>
          <div className="flex-1"/>
          {!CAN_PLAN ? (eventId ? <V4SaveButton eventId={eventId} variant="primary"/> : null) : onPlanClick ? (
            <button type="button" onClick={onPlanClick} data-track="plan_started_mobile" className={'inline-flex ' + BTN_PRIMARY}>{t('planEvening')}</button>
          ) : (
            <a href="/saved" data-track="plan_started_mobile" className={'inline-flex ' + BTN_PRIMARY}>{t('planEvening')}</a>
          )}
        </>
      ) : state === 'doorsale' ? (
        <>
          <StickyState kind="doorsale">{priceAtDoor ? t('badgeDoorsaleWithPrice', { price: priceAtDoor }) : t('badgeDoorsale')}</StickyState>
          <div className="flex-1"/>
          {!CAN_PLAN ? (eventId ? <V4SaveButton eventId={eventId} variant="primary"/> : null) : onPlanClick ? (
            <button type="button" onClick={onPlanClick} data-track="plan_started_mobile" className={'inline-flex ' + BTN_PRIMARY}>{t('planEvening')}</button>
          ) : (
            <a href="/saved" data-track="plan_started_mobile" className={'inline-flex ' + BTN_PRIMARY}>{t('planEvening')}</a>
          )}
        </>
      ) : state === 'inplan' ? (
        <>
          <StickyState kind="inplan">{t('badgeInPlan')}</StickyState>
          <div className="flex-1"/>
          {onPlanClick ? (
            <button type="button" onClick={onPlanClick} data-track="plan_opened_mobile" className={'inline-flex ' + BTN_PRIMARY}>{t('openPlan')}</button>
          ) : (
            <a href="/saved" data-track="plan_opened_mobile" className={'inline-flex ' + BTN_PRIMARY}>{t('openPlan')}</a>
          )}
        </>
      ) : state === 'soldout' ? (
        <>
          <StickyState kind="soldout">{bookedOut ? t('badgeBookedOut') : t('badgeSoldout')}</StickyState>
          <div className="flex-1"/>
          <a href="#similar-events" className={'inline-flex ' + BTN_OUTLINE}>{t('similarEvents')}</a>
        </>
      ) : (
        <>
          <StickyState kind="unknown">{t('badgeNoTicket')}</StickyState>
          <div className="flex-1"/>
          {eventId
            ? <V4SaveButton eventId={eventId} variant="outline"/>
            : <a href="/saved" data-track="event_saved_mobile" className={'inline-flex ' + BTN_PRIMARY}>{t('save')}</a>}
        </>
      )}
    </div>
    </>
  );
}

function StickyState({ kind, children }: { kind: V4BadgeKind; children: React.ReactNode }) {
  return (
    <strong data-v4-badge data-kind={kind} className="min-w-0 truncate text-[16px] font-bold tracking-[-0.01em] text-[var(--v4-ink)]">
      {children}
    </strong>
  );
}
