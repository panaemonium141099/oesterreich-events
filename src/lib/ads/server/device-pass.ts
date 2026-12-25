/**
 * Werbefreie Geräte: ein signiertes, HttpOnly First-Party-Cookie.
 *
 * Wirkt ohne Anmeldung und überlebt das Abmelden. Es enthält nur das
 * Ausstellungsdatum, keine Kennung einer Person oder eines Geräts, und der
 * Browser-Code kann es weder lesen noch fälschen.
 *
 * Gesetzt wird es an zwei Stellen:
 *   - automatisch, sobald ein werbefreies Konto auf dem Gerät angemeldet ist,
 *   - über einen befristeten Link aus /admin/werbung (Freunde, Zweitgeräte).
 */

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export const DEVICE_COOKIE = 'lt_werbefrei';
/** 400 Tage: die Obergrenze, die Browser für Cookies zulassen. */
export const DEVICE_COOKIE_MAX_AGE = 400 * 24 * 60 * 60;
const LINK_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function secret(): string | null {
  return process.env.ADS_DEVICE_SECRET || process.env.CRON_SECRET || null;
}

/** `purpose` trennt Cookie und Link: das eine taugt nie als das andere. */
function sign(purpose: 'geraet' | 'link', payload: string): string | null {
  const key = secret();
  if (!key) return null;
  return createHmac('sha256', key).update(`lt-werbefrei:${purpose}:${payload}`).digest('base64url');
}

function matches(actual: string, expected: string | null): boolean {
  if (!expected) return false;
  const a = Buffer.from(actual);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function createDevicePass(now = new Date()): string | null {
  const day = now.toISOString().slice(0, 10);
  const mac = sign('geraet', day);
  return mac && `${day}.${mac}`;
}

export function isValidDevicePass(value: string | undefined): boolean {
  const [day, mac, rest] = (value ?? '').split('.');
  if (!day || !mac || rest !== undefined) return false;
  return matches(mac, sign('geraet', day));
}

export function createDeviceLinkCode(now = Date.now()): string | null {
  const payload = `${now + LINK_TTL_MS}-${randomBytes(6).toString('hex')}`;
  const mac = sign('link', payload);
  return mac && `${payload}.${mac}`;
}

export function isValidDeviceLinkCode(code: string | null, now = Date.now()): boolean {
  const [payload, mac, rest] = (code ?? '').split('.');
  if (!payload || !mac || rest !== undefined) return false;
  const expires = Number(payload.split('-')[0]);
  return Number.isFinite(expires) && expires > now && matches(mac, sign('link', payload));
}

export function deviceCookieOptions(maxAge = DEVICE_COOKIE_MAX_AGE) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/',
    maxAge,
  };
}
