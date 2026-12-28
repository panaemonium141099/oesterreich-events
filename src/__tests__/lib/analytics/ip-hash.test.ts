import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const SECRET = 'test-schluessel-nur-fuer-tests-0123456789';
const IP = '203.0.113.7';

/** Frisches Modul je Test: der Fehler im Log erscheint nur einmal je Prozess. */
async function load() {
  vi.resetModules();
  return import('@/lib/analytics/ip-hash');
}

let errorLog: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  errorLog.mockRestore();
});

describe('hashClientIp', () => {
  it('gleiche Adresse gleicher Hash, andere Adresse oder anderer Schlüssel nicht', async () => {
    vi.stubEnv('ANALYTICS_IP_SECRET', SECRET);
    const { hashClientIp } = await load();
    const hash = hashClientIp(IP);
    expect(hash).toMatch(/^k1:[0-9a-f]{16}$/);
    expect(hashClientIp(IP)).toBe(hash);
    expect(hashClientIp('203.0.113.8')).not.toBe(hash);
    vi.stubEnv('ANALYTICS_IP_SECRET', `${SECRET}x`);
    expect(hashClientIp(IP)).not.toBe(hash);
    expect(errorLog).not.toHaveBeenCalled();
  });

  it('fester Wert: ändert sich die Rechnung, zählt das Audit jede Adresse doppelt', async () => {
    vi.stubEnv('ANALYTICS_IP_SECRET', SECRET);
    const { hashClientIp } = await load();
    expect(hashClientIp(IP)).toBe('k1:356c7e149c149ffc');
  });

  it('enthält den ohne Schlüssel berechenbaren Hash nicht', async () => {
    vi.stubEnv('ANALYTICS_IP_SECRET', SECRET);
    const { hashClientIp } = await load();
    const old = createHash('sha256').update(`${IP}_analytics_salt`).digest('hex').slice(0, 16);
    expect(hashClientIp(IP)).not.toContain(old);
  });

  it.each([
    ['fehlt', ''],
    ['zu kurz', 'kurz'],
    ['Beispielwert von früher', 'change-me-in-production'],
    ['Zeichen, die .env oder psql anders lesen', `${SECRET}'$x`],
  ])('kein Rückfall auf den alten Zusatz: %s', async (_name, value) => {
    vi.stubEnv('ANALYTICS_IP_SECRET', value);
    const { hashClientIp } = await load();
    expect(hashClientIp(IP)).toBeNull();
    expect(hashClientIp(IP)).toBeNull();
    expect(errorLog).toHaveBeenCalledTimes(1);
    const message = String(errorLog.mock.calls[0][0]);
    expect(message).toContain('ANALYTICS_IP_SECRET');
    if (value) expect(message).not.toContain(value);
  });
});

describe('Traffic-Audit rechnet dieselbe Form', () => {
  const script = readFileSync('docs/ops/cloudflare/traffic-audit.py', 'utf8');

  it('Präfix, Länge und Schlüsselformat stimmen überein', async () => {
    vi.stubEnv('ANALYTICS_IP_SECRET', SECRET);
    const { hashClientIp, IP_HASH_PREFIX } = await load();
    expect(script).toContain(`IP_HASH_PREFIX = "${IP_HASH_PREFIX}"`);
    expect(script).toContain(`IP_HASH_LENGTH = ${hashClientIp(IP)!.length - IP_HASH_PREFIX.length}`);
    expect(script).toContain('IP_SECRET_FORMAT = re.compile(r"[A-Za-z0-9_-]{32,}")');
    expect(script).toContain(`extensions.hmac(ip_hash, :'ip_key', 'sha256')`);
  });

  it('liest Adressen nur umgerechnet und nie Zeilen ohne Hash', () => {
    const loaders = script.slice(script.indexOf('def load_abroad('), script.indexOf('def load_countries('));
    expect(loaders.match(/\{address\} ip_hash/g)).toHaveLength(2);
    expect(loaders.match(/and ip_hash is not null/g)).toHaveLength(2);
    expect(loaders).not.toMatch(/, ip_hash, session_id/);
  });

  it('kein Schlüssel im Repo', () => {
    expect(readFileSync('.env.example', 'utf8')).toMatch(/^ANALYTICS_IP_SECRET=\s*$/m);
  });
});
