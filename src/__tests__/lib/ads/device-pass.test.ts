import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createDeviceLinkCode, createDevicePass, deviceCookieOptions, isValidDeviceLinkCode, isValidDevicePass,
} from '@/lib/ads/server/device-pass';
import { addForAddress, countForAddress, sweepAddresses } from '@/lib/ads/server/address-counter';

describe('Gerätecookie', () => {
  beforeEach(() => vi.stubEnv('CRON_SECRET', 'geheim'));
  afterEach(() => vi.unstubAllEnvs());

  it('gilt nur unverändert und nur mit demselben Schlüssel', () => {
    const pass = createDevicePass()!;
    expect(isValidDevicePass(pass)).toBe(true);
    for (const bad of [undefined, '', '1', 'true', pass + 'x', pass.replace(/^\d{4}/, '2030'), `${pass}.x`, '2026-11-05.']) {
      expect(isValidDevicePass(bad)).toBe(false);
    }
    vi.stubEnv('CRON_SECRET', 'anders');
    expect(isValidDevicePass(pass)).toBe(false);
  });

  it('ohne Schlüssel gibt es weder Cookie noch Link', () => {
    vi.stubEnv('CRON_SECRET', '');
    expect(createDevicePass()).toBeNull();
    expect(createDeviceLinkCode()).toBeNull();
    expect(isValidDevicePass('2026-11-05.x')).toBe(false);
  });

  it('der Link läuft nach sieben Tagen ab und taugt nicht als Cookie', () => {
    const now = Date.now();
    const code = createDeviceLinkCode(now)!;
    expect(isValidDeviceLinkCode(code, now + 6 * 86_400_000)).toBe(true);
    expect(isValidDeviceLinkCode(code, now + 8 * 86_400_000)).toBe(false);
    expect(isValidDeviceLinkCode(code.replace(/^\d/, '9'), now)).toBe(false);
    expect(isValidDeviceLinkCode(null)).toBe(false);
    expect(isValidDevicePass(code)).toBe(false);
    expect(isValidDeviceLinkCode(createDevicePass())).toBe(false);
  });

  it('das Cookie ist für Skripte unsichtbar', () => {
    expect(deviceCookieOptions()).toMatchObject({ httpOnly: true, sameSite: 'lax', path: '/' });
  });
});

describe('Zähler je Adresse', () => {
  it('zählt je Stunde und vergisst danach', () => {
    addForAddress('a', 0);
    addForAddress('a', 10);
    expect(countForAddress('a', 20)).toBe(2);
    expect(countForAddress('b', 20)).toBe(0);
    expect(countForAddress('a', 3_600_001)).toBe(0);
  });
});

describe('Zähler je Adresse', () => {
  it('löscht abgelaufene Adressen, statt sie nur zu übergehen', () => {
    const t = Date.parse('2030-01-01T00:00:00Z');
    addForAddress('192.0.2.9', t);
    expect(sweepAddresses(t + 1000)).toBeGreaterThan(0);
    expect(sweepAddresses(t + 60 * 60 * 1000 + 1)).toBe(0);
  });
});
