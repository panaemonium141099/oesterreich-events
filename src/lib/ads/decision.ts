'use client';

/**
 * Fragt den Server, ob dieser Seitenaufruf Werbung zeigen darf.
 *
 * Bewusst ohne Zwischenspeicher: jede Seite fragt neu, damit eine Anmeldung,
 * eine Abmeldung oder ein umgelegter Schalter schnell gilt. Fehler, Zeitablauf
 * und unverständliche Antworten sind ein Nein.
 */

import type { AdUnitKey } from './ad-units';
import { AD_BLOCK_REASONS, type AdBlockReason } from './reasons';

export type AdDecision =
  | { allowed: true; cfg: number | null }
  | { allowed: false; reason: AdBlockReason; cfg: number | null };

const TIMEOUT_MS = 8_000;

export function parseDecision(status: number, body: unknown): AdDecision {
  const b = (body && typeof body === 'object' ? body : {}) as { allowed?: unknown; reason?: unknown; cfg?: unknown };
  const cfg = typeof b.cfg === 'number' ? b.cfg : null;
  if (status === 200 && b.allowed === true) return { allowed: true, cfg };
  const known = (AD_BLOCK_REASONS as readonly unknown[]).includes(b.reason);
  return { allowed: false, reason: known ? (b.reason as AdBlockReason) : 'fehler', cfg };
}

/** Grobe Herkunft, damit der Server eine Welle erkennt. Keine Adresse. */
export function referrerKind(referrer: string): 'leer' | 'google' | 'andere' {
  if (referrer === '') return 'leer';
  try {
    return /(^|\.)google\.[a-z]{2,3}(\.[a-z]{2})?$/i.test(new URL(referrer).hostname) ? 'google' : 'andere';
  } catch {
    return 'andere';
  }
}

/** `again`: Nachfrage zum selben Seitenaufruf, sie zählt nicht noch einmal gegen die Adresse. */
export async function fetchAdDecision(
  unit: AdUnitKey, path: string, signal: AbortSignal, again = false,
): Promise<AdDecision> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(abort, TIMEOUT_MS);
  try {
    const query = new URLSearchParams({ unit, path, ref: referrerKind(document.referrer) });
    if (again) query.set('again', '1');
    const res = await fetch(`/api/me/ads?${query}`, {
      credentials: 'same-origin', cache: 'no-store', signal: controller.signal,
    });
    return parseDecision(res.status, await res.json().catch(() => null));
  } catch {
    return { allowed: false, reason: 'fehler', cfg: null };
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
  }
}
