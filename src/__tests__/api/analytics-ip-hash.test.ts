import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const inserted: Array<Record<string, unknown>> = [];
vi.mock('@/lib/supabase/server', () => ({
  createServerSupabaseClient: async () => ({
    auth: { getUser: async () => ({ data: { user: null } }) },
    from: () => ({
      insert: async (rows: Record<string, unknown> | Array<Record<string, unknown>>) => {
        inserted.push(...(Array.isArray(rows) ? rows : [rows]));
        return { error: null };
      },
    }),
  }),
}));

import { POST as postAnalytics } from '@/app/api/analytics/route';
import { POST as postSignals } from '@/app/api/app/v1/signals/route';

const IP = '203.0.113.7';
const EVENT = '11111111-1111-4111-8111-111111111111';

function request(path: string, body: unknown) {
  return new NextRequest(`https://example.test${path}`, {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json', 'x-forwarded-for': IP },
  });
}

async function storedHashes() {
  inserted.length = 0;
  const web = await postAnalytics(request('/api/analytics', { type: 'page_view', page: '/', sessionId: 's' }));
  const app = await postSignals(request('/api/app/v1/signals', {
    deviceId: EVENT, consent: true, events: [{ type: 'event_open', eventId: EVENT }],
  }));
  expect([web.status, app.status]).toEqual([200, 202]);
  expect(inserted).toHaveLength(2);
  return inserted.map((row) => row.ip_hash);
}

describe('ip_hash in analytics_events', () => {
  beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}); });
  afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

  it('Website und App speichern dieselbe Form, nie die Adresse', async () => {
    vi.stubEnv('ANALYTICS_IP_SECRET', 'test-schluessel-nur-fuer-tests-0123456789');
    const [web, app] = await storedHashes();
    expect(web).toMatch(/^k1:[0-9a-f]{16}$/);
    expect(app).toBe(web);
    expect(JSON.stringify(inserted)).not.toContain(IP);
  });

  it('ohne Schlüssel wird weiter gezählt, aber ohne Hash', async () => {
    vi.stubEnv('ANALYTICS_IP_SECRET', '');
    expect(await storedHashes()).toEqual([null, null]);
  });
});
