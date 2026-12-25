/**
 * Prüfungen, die nur der Browser machen kann, bevor er den Server fragt.
 * Pur über `AdEnvironment`, damit jede Regel ohne Browser getestet ist.
 */

import { getSite } from '@/lib/site';
import { adsBuiltIn, adSlotId, adUnitForPath, type AdUnitKey } from './ad-units';
import type { AdBlockReason } from './reasons';

export interface AdEnvironment {
  hostname: string;
  pathname: string;
  userAgent: string;
  webdriver: boolean;
  /** Seite steckt in einem fremden Rahmen (Einbettung). */
  framed: boolean;
}

/**
 * Fernsteuerung, die sich zu erkennen gibt: eigene Testläufe und der
 * eingebaute Browser der Entwicklungswerkzeuge. Nur ein Zusatz: getarnte
 * Automation erkennt das nicht, dafür gibt es Adresse, Gerät und Server.
 * [^u]: CUBOT ist eine Handymarke.
 */
const DECLARED_AUTOMATION = /HeadlessChrome|Playwright|Puppeteer|Electron|Claude\/|(?:^|[^u])bot\b|crawler|spider/i;

export function isDeclaredAutomation(userAgent: string): boolean {
  return userAgent === '' || DECLARED_AUTOMATION.test(userAgent);
}

/** Nur die echte Adresse der Seite: localhost, Vorschau und IP-Aufrufe nie. */
export function isProductionHost(hostname: string): boolean {
  const { domain } = getSite();
  return hostname === domain || hostname === `www.${domain}`;
}

export function readAdEnvironment(): AdEnvironment {
  let framed = true;
  try {
    framed = window.top !== window.self;
  } catch {
    /* Zugriff verweigert: fremder Rahmen */
  }
  return {
    hostname: window.location.hostname,
    pathname: window.location.pathname,
    userAgent: navigator.userAgent,
    webdriver: navigator.webdriver === true,
    framed,
  };
}

/** null: von hier aus spricht nichts gegen Werbung, der Server entscheidet. */
export function clientBlockReason(unit: AdUnitKey, env: AdEnvironment): AdBlockReason | null {
  if (!adsBuiltIn() || adSlotId(unit) === '') return 'build_aus';
  if (adUnitForPath(env.pathname) !== unit) return 'seite';
  if (!isProductionHost(env.hostname) || env.framed) return 'umgebung';
  if (env.webdriver || isDeclaredAutomation(env.userAgent)) return 'automation';
  return null;
}
