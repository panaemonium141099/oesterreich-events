import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hardNavigationTarget } from '@/components/Ads/AdsDocumentGuard';
import { consentFromTcData, readConsentState } from '@/lib/ads/consent-state';
import { fetchAdDecision, parseDecision, referrerKind } from '@/lib/ads/decision';

const trackEvent = vi.fn();
vi.mock('@/lib/analytics', () => ({ trackEvent: (...a: unknown[]) => trackEvent(...a) }));

describe('Antwort des Servers', () => {
  it('nur 200 mit allowed: true ist ein Ja', () => {
    expect(parseDecision(200, { allowed: true, cfg: 4 })).toEqual({ allowed: true, cfg: 4 });
    expect(parseDecision(200, { allowed: 'true' }).allowed).toBe(false);
    expect(parseDecision(500, { allowed: true }).allowed).toBe(false);
    expect(parseDecision(200, null)).toEqual({ allowed: false, reason: 'fehler', cfg: null });
    expect(parseDecision(200, { allowed: false, reason: 'konto', cfg: 4 })).toEqual({ allowed: false, reason: 'konto', cfg: 4 });
    expect(parseDecision(200, { allowed: false, reason: '<x>' })).toMatchObject({ reason: 'fehler' });
  });

  it('ein Netzfehler ist ein Nein', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
    await expect(fetchAdDecision('blog', '/blog/x', new AbortController().signal)).resolves.toMatchObject({ allowed: false });
    vi.unstubAllGlobals();
  });

  it('Herkunft ohne Adresse', () => {
    expect(referrerKind('')).toBe('leer');
    expect(referrerKind('https://www.google.co.uk/')).toBe('google');
    expect(referrerKind('https://google.evil.example/')).toBe('andere');
    expect(referrerKind('kaputt')).toBe('andere');
  });
});

describe('Volle Seitenladung nach dem Google-Skript', () => {
  const click = { defaultPrevented: false, button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false };
  const here = 'https://example.test/blog/a?x=1';
  it('nur für einen einfachen Klick auf einen anderen Pfad derselben Seite', () => {
    expect(hardNavigationTarget(click, { href: 'https://example.test/auth/login', target: '' }, here)).toBe('https://example.test/auth/login');
    expect(hardNavigationTarget(click, { href: 'https://example.test/blog/a#kapitel', target: '' }, here)).toBeNull();
    expect(hardNavigationTarget(click, { href: 'https://andere.test/x', target: '' }, here)).toBeNull();
    expect(hardNavigationTarget(click, { href: 'mailto:a@example.test', target: '' }, here)).toBeNull();
    expect(hardNavigationTarget(click, { href: 'https://example.test/x', target: '_blank' }, here)).toBeNull();
    expect(hardNavigationTarget(click, { href: 'https://example.test/x', target: '', download: true }, here)).toBeNull();
    for (const over of [{ button: 1 }, { ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { defaultPrevented: true }]) {
      expect(hardNavigationTarget({ ...click, ...over }, { href: 'https://example.test/x', target: '' }, here)).toBeNull();
    }
  });
});

describe('Einwilligung, nur zum Zählen', () => {
  it('ordnet die Antworten der CMP ein', () => {
    expect(consentFromTcData(null, false)).toBe('unbekannt');
    expect(consentFromTcData({ gdprApplies: false }, true)).toBe('entfaellt');
    expect(consentFromTcData({ gdprApplies: true, eventStatus: 'cmpuishown' }, true)).toBe('offen');
    expect(consentFromTcData({ gdprApplies: true, eventStatus: 'useractioncomplete', purpose: { consents: { 1: true } } }, true)).toBe('ja');
    expect(consentFromTcData({ gdprApplies: true, eventStatus: 'tcloaded', purpose: { consents: {} } }, true)).toBe('nein');
    // Meldung noch nicht fertig: keine Entscheidung, also auch kein Nein.
    expect(consentFromTcData({ gdprApplies: true, purpose: { consents: {} } }, true)).toBe('unbekannt');
  });

  describe('Abfrage an der Meldung', () => {
    const win = window as unknown as { __tcfapi?: unknown };
    afterEach(() => { delete win.__tcfapi; });

    // Verhalten von Googles Meldung am 28.12.2026: getTCData antwortet nie.
    const googleCmp = (data: object) => vi.fn((cmd: string, _v: number, cb: (d: unknown, ok: boolean) => void) => {
      if (cmd === 'addEventListener') cb({ ...data, listenerId: 7 }, true);
      else if (cmd === 'getTCData') cb(null, false);
    });

    it('liest die Zustimmung und meldet den Listener wieder ab', () => {
      const api = googleCmp({ gdprApplies: true, eventStatus: 'tcloaded', purpose: { consents: { 1: true } } });
      win.__tcfapi = api;
      expect(readConsentState()).toBe('ja');
      expect(api).toHaveBeenLastCalledWith('removeEventListener', 2, expect.any(Function), 7);
    });

    it('ohne Meldung oder bei einem Fehler unbekannt', () => {
      expect(readConsentState()).toBe('unbekannt');
      win.__tcfapi = () => { throw new Error('kaputt'); };
      expect(readConsentState()).toBe('unbekannt');
    });
  });
});

describe('Messung je Seitenaufruf', () => {
  beforeEach(() => trackEvent.mockClear());
  afterEach(() => vi.resetModules());

  it('sendet den Endzustand einmal, Zwischenstände erst beim Verlassen', async () => {
    const { startAdView } = await import('@/lib/ads/telemetry');
    const view = startAdView('blog');
    view.flush();
    expect(trackEvent).not.toHaveBeenCalled();
    view.set('faehig');
    view.set('container', { size: '300x250' });
    expect(trackEvent).not.toHaveBeenCalled();
    view.flush();
    view.flush();
    expect(trackEvent).toHaveBeenCalledTimes(1);
    view.set('gefuellt');
    view.set('gefuellt');
    expect(trackEvent).toHaveBeenCalledTimes(2);
    const [first, second] = trackEvent.mock.calls.map((c) => c[1]);
    expect(first).toMatchObject({ n: 1, state: 'container', size: '300x250', unit: 'blog' });
    expect(second).toMatchObject({ n: 2, state: 'gefuellt', v: first.v });
  });

  it('ein Fehler der Messung stört die Seite nicht', async () => {
    trackEvent.mockImplementationOnce(() => { throw new Error('kaputt'); });
    const { startAdView } = await import('@/lib/ads/telemetry');
    expect(() => startAdView('blog').set('leer')).not.toThrow();
  });
});
