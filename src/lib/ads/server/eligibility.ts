/**
 * Darf dieser Seitenaufruf Werbung zeigen? Alle Regeln an einer Stelle, pur.
 *
 * Getrennt von der Frage, ob jemand die Website benutzen darf: ein Nein hier
 * sperrt niemanden aus, die Seite erscheint nur ohne Werbung. Im Zweifel Nein.
 */

import { adUnitForPath, isAdUnitKey, type AdUnitKey } from '../ad-units';
import { isDeclaredAutomation, isProductionHost } from '../environment';
import type { AdBlockReason } from '../reasons';
import type { AdSettings, TrafficSignature } from './settings';

/** Hier leben die Besucher der Website; Wellen-Muster ohne Land gelten hier nicht. */
export const HOME_COUNTRIES: ReadonlySet<string> = new Set(['AT', 'DE', 'CH']);

/** Länger schreibt kein Browser seine Kennung, und der Traffic-Audit beurteilt sie dann nicht. */
const MAX_USER_AGENT = 512;

export type ReferrerKind = 'leer' | 'google' | 'andere';

export interface EligibilityInput {
  builtIn: boolean;
  host: string;
  unit: unknown;
  path: unknown;
  userAgent: string;
  country: string | null;
  referrer: ReferrerKind;
  devicePass: boolean;
  /** null: nicht angemeldet. */
  account: { adFree: boolean } | null;
  /** Bisherige Entscheidungen dieser Adresse in der laufenden Stunde. */
  addressCount: number;
  settings: AdSettings | null;
}

export type EligibilityResult =
  | { allowed: true; unit: AdUnitKey }
  | { allowed: false; reason: AdBlockReason };

export function matchesSignature(
  sig: TrafficSignature, userAgent: string, country: string | null, referrer: ReferrerKind,
): boolean {
  if (sig.ua !== userAgent) return false;
  if (sig.ref_mode !== 'alle' && sig.ref_mode !== referrer) return false;
  if (sig.country === '*') return country !== null && !HOME_COUNTRIES.has(country);
  return sig.country === country;
}

export function decideEligibility(input: EligibilityInput): EligibilityResult {
  const no = (reason: AdBlockReason): EligibilityResult => ({ allowed: false, reason });
  if (!input.builtIn) return no('build_aus');
  if (!isProductionHost(input.host.split(':')[0])) return no('umgebung');
  if (!isAdUnitKey(input.unit) || typeof input.path !== 'string' || adUnitForPath(input.path) !== input.unit) {
    return no('seite');
  }
  // Werbefreiheit vor allem anderen, damit sie auch bei Störungen gilt.
  if (input.devicePass) return no('geraet');
  if (input.account?.adFree) return no('konto');
  if (input.userAgent.length > MAX_USER_AGENT || isDeclaredAutomation(input.userAgent)) return no('automation');
  const { settings } = input;
  if (!settings) return no('fehler');
  if (!settings.flags.global || !settings.flags.units[input.unit]) return no('schalter');
  if (settings.signatures.some((s) => matchesSignature(s, input.userAgent, input.country, input.referrer))) {
    return no('schutz');
  }
  if (input.addressCount >= settings.maxPerAddressHour) return no('haeufigkeit');
  return { allowed: true, unit: input.unit };
}
