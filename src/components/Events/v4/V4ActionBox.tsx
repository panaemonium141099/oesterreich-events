/**
 * V4ActionBox: Handlungszeile unter dem Kopf der Event-Seite (2026-12,
 * docs/design/seiten-2026-12/event-2.jpg). Preis oder Zustand, dann die
 * Knöpfe, darunter ein Satz. Ohne Kasten; je Zustand füllt eine Box
 * (V4TicketBox, V4FreeBox …) die Plätze.
 */

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import type { V4BadgeKind } from './V4Badge';
import { V4SaveButton } from './V4SaveButton';
import { V4ShareButton } from './V4ShareButton';
import { BTN_OUTLINE, BTN_PRIMARY } from './action-styles';

export function V4ActionBox({ state, lead, hint, children }: {
  state: string;
  lead?: ReactNode;
  hint?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div data-v4-side-box={state} className="pt-5 md:pt-[26px]">
      {lead && <div className="mb-4">{lead}</div>}
      <div className="flex flex-wrap items-center gap-2.5 md:gap-3">{children}</div>
      {hint && <p className="mt-3 mb-0 text-[14px] leading-[1.5] text-[var(--v4-ink-50)]">{hint}</p>}
    </div>
  );
}

/** Zustand in großer Schrift, wo sonst der Preis steht. */
export function StateText({ kind, children }: { kind: V4BadgeKind; children: ReactNode }) {
  return (
    <strong data-v4-badge data-kind={kind} className="block text-[26px] font-bold leading-[1.1] tracking-[-0.03em] text-[var(--v4-ink)] md:text-[32px]">
      {children}
    </strong>
  );
}

/** „Abend planen": öffnet den Assistenten, ohne Callback führt er zu den Plänen. */
export function PlanButton({ onPlanClick, primary = false, hideOnPhone = false, label }: {
  onPlanClick?: () => void;
  primary?: boolean;
  /** Am Handy steht derselbe Knopf schon in der festen Leiste. */
  hideOnPhone?: boolean;
  label: string;
}) {
  const className = (hideOnPhone ? 'hidden md:inline-flex ' : 'inline-flex max-md:flex-1 ') + (primary ? BTN_PRIMARY : BTN_OUTLINE);
  const body = (
    <>
      {!primary && (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
      )}
      {label}
    </>
  );
  return onPlanClick
    ? <button type="button" onClick={onPlanClick} data-track="plan_started" className={className}>{body}</button>
    : <a href="/saved" data-track="plan_started" className={className}>{body}</a>;
}

/** Route, Merken und Teilen: in jedem Zustand gleich. */
export function CommonActions({ eventId, mapsUrl, savePrimary = false }: {
  eventId: string;
  mapsUrl?: string;
  /** Ohne Pläne (Säule social) ist Merken die Haupthandlung. */
  savePrimary?: boolean;
}) {
  const t = useTranslations('EventDetail');
  return (
    <>
      {savePrimary && <V4SaveButton eventId={eventId} variant="primary"/>}
      {mapsUrl && (
        <a href={mapsUrl} target="_blank" rel="noopener noreferrer" data-track="route_opened" className={'inline-flex max-md:flex-1 ' + BTN_OUTLINE}>
          {t('openRoute')}
        </a>
      )}
      {!savePrimary && <V4SaveButton eventId={eventId}/>}
      <V4ShareButton/>
    </>
  );
}
