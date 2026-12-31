import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdDecision } from '@/lib/ads/decision';

/**
 * Lebenszyklus des Anzeigenblocks (docs/ADS.md). Google ist überall eine
 * Attrappe: kein Test lädt adsbygoogle.js oder erzeugt eine Anfrage.
 */

const state = vi.hoisted(() => ({
  env: { hostname: '', pathname: '/blog/x', userAgent: 'Mozilla/5.0 Chrome/160', webdriver: false, framed: false },
  decision: { allowed: true, cfg: 9 } as AdDecision,
  human: () => {},
  scriptOk: true,
  scriptLoads: 0,
  claimed: new Set<string>(),
}));
const trackEvent = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', () => ({ usePathname: () => state.env.pathname }));
vi.mock('@/lib/analytics', () => ({ trackEvent }));
vi.mock('@/lib/ads/environment', async (original) => ({
  ...(await original<typeof import('@/lib/ads/environment')>()), readAdEnvironment: () => state.env,
}));
vi.mock('@/lib/ads/human-gesture', () => ({
  waitForHumanUse: () => new Promise<void>((resolve) => { state.human = resolve; }),
}));
const fetchAdDecision = vi.hoisted(() => vi.fn());
vi.mock('@/lib/ads/decision', () => ({ fetchAdDecision }));
vi.mock('@/lib/ads/google-script', () => ({
  initialisationUsed: (unit: string) => state.claimed.has(unit),
  claimInitialisation: (unit: string) => !state.claimed.has(unit) && Boolean(state.claimed.add(unit)),
  loadGoogleScript: () => { state.scriptLoads += 1; return Promise.resolve(state.scriptOk); },
}));

let near: () => void = () => {};
let away: () => void = () => {};
let top = 3000;

async function load() {
  vi.resetModules();
  const [{ AdSlot }, { getSite }] = await Promise.all([import('@/components/Ads/AdSlot'), import('@/lib/site')]);
  state.env.hostname = getSite().domain;
  return AdSlot;
}
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const human = async () => { await act(async () => state.human()); await settle(); };
const approach = async () => { await act(async () => near()); await settle(); };
const pushes = () => window.adsbygoogle?.length ?? 0;
const container = () => document.querySelector('[data-ad-container]');
const views = () => trackEvent.mock.calls.filter((c) => c[0] === 'ad_view').map((c) => c[1]);
const setStatus = async (value: string) => {
  await act(async () => document.querySelector('ins')!.setAttribute('data-ad-status', value));
  await settle();
};

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_ADS_ENABLED', 'true');
  vi.stubEnv('NEXT_PUBLIC_ADSENSE_CLIENT_ID', 'ca-pub-test');
  vi.stubEnv('NEXT_PUBLIC_ADSENSE_SLOT_BLOG', '1');
  vi.stubEnv('NEXT_PUBLIC_ADSENSE_SLOT_EVENT', '3');
  Object.assign(state, { decision: { allowed: true, cfg: 9 }, scriptOk: true, scriptLoads: 0, human: () => {} });
  state.env = { hostname: '', pathname: '/blog/x', userAgent: 'Mozilla/5.0 Chrome/160', webdriver: false, framed: false };
  state.claimed.clear();
  fetchAdDecision.mockReset().mockImplementation(async () => state.decision);
  trackEvent.mockClear();
  window.adsbygoogle = [];
  top = 3000;
  const active = new Set<(e: Array<{ isIntersecting: boolean }>) => void>();
  near = () => [...active].forEach((cb) => cb([{ isIntersecting: true }]));
  away = () => [...active].forEach((cb) => cb([{ isIntersecting: false }]));
  vi.stubGlobal('IntersectionObserver', class {
    constructor(private cb: (e: Array<{ isIntersecting: boolean }>) => void) {}
    observe() { active.add(this.cb); }
    disconnect() { active.delete(this.cb); }
  });
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({ top, width: 700 }) as DOMRect);
  Object.defineProperty(window.screen, 'width', { value: 1200, configurable: true });
  Object.defineProperty(window.screen, 'height', { value: 900, configurable: true });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('AdSlot', () => {
  it('Reihenfolge: Mensch, Server, Fläche, Nähe, Skript, eine Initialisierung', async () => {
    const AdSlot = await load();
    render(<AdSlot unit="blog" />);
    await settle();
    expect(fetchAdDecision).not.toHaveBeenCalled();
    expect(container()).toBeNull();

    await human();
    expect(fetchAdDecision).toHaveBeenCalledTimes(1);
    expect(container()).not.toBeNull();
    expect(document.querySelector('ins')).toBeNull();
    expect(state.scriptLoads).toBe(0);

    await approach();
    expect(state.scriptLoads).toBe(1);
    expect(pushes()).toBe(1);
    const ins = document.querySelector('ins')!;
    expect(ins.style.width).toBe('336px');
    expect(ins.style.height).toBe('280px');
    // Feste Größe: diese beiden Attribute würden Google die Höhe ändern lassen.
    expect(ins.hasAttribute('data-ad-format')).toBe(false);
    expect(ins.hasAttribute('data-full-width-responsive')).toBe(false);

    await setStatus('filled');
    expect(views().at(-1)).toMatchObject({ state: 'gefuellt', cfg: 9, size: '336x280' });
    expect(pushes()).toBe(1);
  });

  it.each(['konto', 'geraet', 'schalter', 'schutz', 'fehler'] as const)('Nein (%s): kein Container, kein Skript', async (reason) => {
    state.decision = { allowed: false, reason, cfg: 9 };
    const AdSlot = await load();
    render(<AdSlot unit="blog" />);
    await human();
    await approach();
    expect(container()).toBeNull();
    expect(state.scriptLoads + pushes()).toBe(0);
    expect(views()).toEqual([expect.objectContaining({ state: 'nicht_faehig', reason })]);
  });

  it.each([
    ['fremde Adresse', { hostname: 'localhost' }],
    ['Fernsteuerung', { webdriver: true }],
    ['Einbettung', { framed: true }],
    ['andere Seite', { pathname: '/auth/login' }],
  ])('%s: nicht einmal eine Serverfrage', async (_n, over) => {
    const AdSlot = await load();
    Object.assign(state.env, over);
    render(<AdSlot unit="blog" />);
    await human();
    expect(fetchAdDecision).not.toHaveBeenCalled();
    expect(container()).toBeNull();
  });

  it('ohne Slot-Nummer, dünne Seite, Build aus: gar nichts im Dokument', async () => {
    const AdSlot = await load();
    for (const el of [<AdSlot key="1" unit="uebersicht" />, <AdSlot key="2" unit="blog" eligible={false} />]) {
      expect(render(el).container.innerHTML).toBe('');
    }
    vi.stubEnv('NEXT_PUBLIC_ADS_ENABLED', '');
    expect(render(<AdSlot unit="blog" />).container.innerHTML).toBe('');
  });

  it('Stelle schon im Bild: keine Fläche, nichts springt', async () => {
    top = 500;
    const AdSlot = await load();
    render(<AdSlot unit="blog" />);
    await human();
    expect(container()).toBeNull();
    expect(views()).toEqual([expect.objectContaining({ reason: 'zu_spaet' })]);
  });

  it('leer unterhalb des Bildes verschwindet, leer im Bild behält den Platz', async () => {
    const AdSlot = await load();
    const first = render(<AdSlot unit="blog" />);
    await human();
    await approach();
    await setStatus('unfilled');
    expect(container()).toBeNull();
    first.unmount();

    state.claimed.clear(); // neues Dokument
    const Again = await load();
    render(<Again unit="blog" />);
    await human();
    await approach();
    top = 300;
    await setStatus('unfilled');
    expect(container()).not.toBeNull();
    expect(views().at(-1)).toMatchObject({ state: 'leer' });
  });

  it('blockiertes Skript: keine Initialisierung, kein leerer Kasten', async () => {
    state.scriptOk = false;
    const AdSlot = await load();
    render(<AdSlot unit="blog" />);
    await human();
    await approach();
    expect(pushes()).toBe(0);
    expect(container()).toBeNull();
    expect(views().at(-1)).toMatchObject({ state: 'skript_fehler' });
  });

  it('schwebende Leisten weichen, solange die Fläche in Bildnähe ist', async () => {
    const root = document.documentElement;
    const AdSlot = await load();
    const { unmount } = render(<AdSlot unit="blog" />);
    await human();
    expect(root.hasAttribute('data-ad-near')).toBe(false);
    await approach();
    expect(root.hasAttribute('data-ad-near')).toBe(true);
    act(() => away());
    expect(root.hasAttribute('data-ad-near')).toBe(false);
    await approach();
    unmount();
    expect(root.hasAttribute('data-ad-near')).toBe(false);
  });

  it('zweiter Block im selben Dokument: keine Initialisierung, keine leere Fläche', async () => {
    const AdSlot = await load();
    const first = render(<AdSlot unit="blog" />);
    await human();
    await approach();
    first.unmount();
    render(<AdSlot unit="blog" />);
    await human();
    await approach();
    expect(pushes()).toBe(1);
    expect(container()).toBeNull();
  });

  it('Adresswechsel bei stehender Seite (Event-Fenster über dem Artikel) verwirft Fläche und Ja', async () => {
    const AdSlot = await load();
    const { rerender } = render(<AdSlot unit="blog" />);
    await human();
    expect(container()).not.toBeNull();

    state.env = { ...state.env, pathname: '/events/1010-wien/2027-01-01/x' };
    rerender(<AdSlot unit="blog" />);
    await settle();
    expect(container()).toBeNull();
    await approach();
    expect(state.scriptLoads).toBe(0);

    // Zurück auf dem Artikel: neue Frage, und das neue Nein gilt.
    state.env = { ...state.env, pathname: '/blog/x' };
    state.decision = { allowed: false, reason: 'konto', cfg: 9 };
    rerender(<AdSlot unit="blog" />);
    await human();
    await approach();
    expect(fetchAdDecision).toHaveBeenCalledTimes(2);
    expect(container()).toBeNull();
    expect(state.scriptLoads + pushes()).toBe(0);
  });

  it('ein altes Ja gilt nicht mehr: vor dem Laden fragt der Block neu', async () => {
    const AdSlot = await load();
    render(<AdSlot unit="blog" />);
    await human();
    state.decision = { allowed: false, reason: 'schalter', cfg: 10 };
    const later = Date.now() + 10 * 60_000;
    vi.spyOn(Date, 'now').mockReturnValue(later);
    await approach();
    expect(fetchAdDecision).toHaveBeenCalledTimes(2);
    expect(state.scriptLoads + pushes()).toBe(0);
    expect(container()).toBeNull();
    expect(views().at(-1)).toMatchObject({ state: 'nicht_faehig', reason: 'schalter' });
  });

  it('die Messung nennt die Seite des Blocks, nicht das Ziel des Besuchers', async () => {
    const AdSlot = await load();
    window.history.replaceState({}, '', '/blog/x');
    const { unmount } = render(<AdSlot unit="blog" />);
    await human();
    window.history.replaceState({}, '', '/map');
    unmount();
    expect(trackEvent.mock.calls.at(-1)).toEqual(['ad_view', expect.objectContaining({ state: 'container' }), '/blog/x']);
  });

  it('verlässt der Besucher die Seite während der Prüfung, passiert nichts mehr', async () => {
    let answer: (d: AdDecision) => void = () => {};
    fetchAdDecision.mockImplementation(() => new Promise((r) => { answer = r; }));
    const AdSlot = await load();
    const { unmount } = render(<AdSlot unit="blog" />);
    await human();
    unmount();
    await act(async () => answer({ allowed: true, cfg: 9 }));
    await settle();
    expect(state.scriptLoads + pushes()).toBe(0);
  });
});
