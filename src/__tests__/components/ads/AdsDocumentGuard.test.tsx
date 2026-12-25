import { fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** Das Google-Skript bleibt auf der Seite, für die es geladen wurde. */

const s = vi.hoisted(() => ({ pathname: '/', scriptPath: null as string | null }));
vi.mock('next/navigation', () => ({ usePathname: () => s.pathname }));
vi.mock('@/lib/ads/google-script', () => ({ googleScriptPath: () => s.scriptPath }));

import { clearAdConsent } from '@/components/Ads/AdConsentReset';
import { AdsDocumentGuard } from '@/components/Ads/AdsDocumentGuard';

const assign = vi.fn();
const reload = vi.fn();
const fetchMock = vi.fn();
const original = window.location;

function at(pathname: string) {
  s.pathname = pathname;
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: { href: `https://example.test${pathname}`, pathname, origin: 'https://example.test', assign, reload },
  });
}

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_ADS_ENABLED', 'true');
  vi.stubEnv('NEXT_PUBLIC_ADSENSE_CLIENT_ID', 'ca-pub-test');
  s.scriptPath = null;
  assign.mockClear();
  reload.mockClear();
  fetchMock.mockReset().mockResolvedValue({ ok: true });
  vi.stubGlobal('fetch', fetchMock);
  sessionStorage.clear();
  at('/blog/a');
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  Object.defineProperty(window, 'location', { configurable: true, value: original });
  document.cookie = 'sb-api-auth-token=; expires=Thu, 01 Jan 1970 00:00:00 GMT';
});

const page = (href: string) => render(<><AdsDocumentGuard /><a href={href}><span>weiter</span></a></>);

describe('AdsDocumentGuard', () => {
  it('ohne Google-Skript bleibt die Navigation unberührt', () => {
    const { getByText } = page('https://example.test/auth/login');
    fireEvent.click(getByText('weiter'));
    expect(assign).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
  });

  it('mit Google-Skript wird der Link zur vollen Seitenladung', () => {
    s.scriptPath = '/blog/a';
    const { getByText } = page('https://example.test/auth/login');
    // false: preventDefault wurde gerufen, next/link und RouteTransitions lassen den Klick liegen.
    expect(fireEvent.click(getByText('weiter'))).toBe(false);
    expect(assign).toHaveBeenCalledWith('https://example.test/auth/login');
  });

  it('router.push und Zurück am Link vorbei laden neu, dieselbe Seite nicht', () => {
    s.scriptPath = '/blog/a';
    const { rerender } = render(<AdsDocumentGuard />);
    expect(reload).not.toHaveBeenCalled();
    at('/map');
    rerender(<AdsDocumentGuard />);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('gleicht das Gerät einmal je Sitzung ab, nur bei Angemeldeten', () => {
    render(<AdsDocumentGuard />).unmount();
    expect(fetchMock).not.toHaveBeenCalled();
    document.cookie = 'sb-api-auth-token=x';
    render(<AdsDocumentGuard />).unmount();
    render(<AdsDocumentGuard />).unmount();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('/api/me/ads?sync=1');
  });
});

describe('google-script', () => {
  it('lädt einmal je Dokument, meldet Blockade und vergibt jede Initialisierung einmal', async () => {
    const real = await vi.importActual<typeof import('@/lib/ads/google-script')>('@/lib/ads/google-script');
    const added: HTMLScriptElement[] = [];
    vi.spyOn(document.head, 'appendChild').mockImplementation((n) => { added.push(n as HTMLScriptElement); return n; });
    expect(real.googleScriptPath()).toBeNull();
    const first = real.loadGoogleScript();
    expect(real.loadGoogleScript()).toBe(first);
    expect(added).toHaveLength(1);
    expect(real.googleScriptPath()).toBe('/blog/a');
    added[0].dispatchEvent(new Event('error'));
    await expect(first).resolves.toBe(false);
    // Blockiert heißt: nichts geladen, die Navigation bleibt schnell.
    expect(real.googleScriptPath()).toBeNull();
    expect([real.claimInitialisation('blog'), real.claimInitialisation('blog')]).toEqual([true, false]);
    vi.restoreAllMocks();
  });
});

describe('Widerruf der Werbe-Einwilligung', () => {
  it('löscht die Cookies von Google auf der eigenen Domain, sonst keine', () => {
    const written: string[] = [];
    const doc = { set cookie(v: string) { written.push(v); }, get cookie() { return ''; } };
    clearAdConsent(doc, 'www.example.test');
    expect(written.every((w) => w.includes('expires=Thu, 01 Jan 1970'))).toBe(true);
    expect(written.some((w) => w.startsWith('FCCDCF=;') && w.endsWith('domain=.example.test'))).toBe(true);
    expect(written.some((w) => /^(sb-|lt_)/.test(w))).toBe(false);
  });
});
