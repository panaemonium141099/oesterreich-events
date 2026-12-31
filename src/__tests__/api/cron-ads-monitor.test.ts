// @vitest-environment node
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getSite } from '@/lib/site';

const m = vi.hoisted(() => ({ rows: [] as Record<string, unknown>[], mail: vi.fn() }));
const thresholds = {
  baselineDays: 5, minPageviews: 10, minAttempts: 10, spikeFactor: 3, waveShare: 0.5, abroadAttemptShare: 0.5,
  minFillRate: 0.5, scriptErrorShare: 0.5, decisionErrorShare: 0.5, misplacedAttempts: 0,
};
const units = { blog: true, aktivitaet: true, event: true, uebersicht: true };

vi.mock('@/lib/notify-operator', () => ({ notifyOperator: m.mail }));
vi.mock('@/lib/ads/server/settings', () => ({
  parseFlags: (flags: unknown) => flags,
  adsServiceClient: () => ({
    from: (table: string) => ({
      select: () => {
        const chain = {
          eq: (_: string, key: string) => ({
            maybeSingle: async () => ({ data: key === 'ads_monitor' ? { value: thresholds } : { updated_at: new Date().toISOString() }, error: null }),
          }),
          gte: () => chain, lte: () => chain, order: () => chain,
          range: async (from: number) => ({
            data: from > 0 ? [] : table === 'ad_daily' ? m.rows : [{ id: 1, flags: { global: true, units }, account: null, valid_from: '2026-11-01T00:00:00Z' }],
            error: null,
          }),
        };
        return chain;
      },
    }),
  }),
}));

import { GET } from '@/app/api/cron/ads-monitor/route';

const day = (d: string, gefuellt: number, leer: number) => ({
  day: d, site: 'AT', page_type: 'event', country: 'AT', bot_class: 'unauffaellig', config_id: 1,
  pageviews: 40, init_attempts: 20, ad_views: 20, states: { gefuellt, leer }, reasons: {},
});
const run = (query = '') => GET(new NextRequest(`https://${getSite().domain}/api/cron/ads-monitor?day=2026-11-04${query}`, {
  headers: { authorization: 'Bearer test-secret' },
}));

beforeEach(() => {
  vi.stubEnv('CRON_SECRET', 'test-secret');
  m.mail.mockReset().mockResolvedValue(true);
  m.rows = [day('2026-11-03', 0, 20), day('2026-11-04', 18, 2)];
});

describe('GET /api/cron/ads-monitor: Google liefert wieder', () => {
  it('schickt genau eine Mail, auch ohne Warnungen', async () => {
    const res = await run();
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ mailed: false, resumedMailed: true, warnings: [] });
    expect(m.mail).toHaveBeenCalledTimes(1);
    expect(m.mail.mock.calls[0][0].subject).toBe('Google liefert wieder Werbung aus');
  });
  it('schickt nichts dergleichen, solange die Plätze leer bleiben', async () => {
    m.rows = [day('2026-11-03', 0, 20), day('2026-11-04', 0, 20)];
    expect(await (await run()).json()).toMatchObject({ resumed: null, resumedMailed: false });
    expect(m.mail.mock.calls.map((c) => c[0].subject)).not.toContain('Google liefert wieder Werbung aus');
  });
  it('dry=1 meldet das Ergebnis ohne Mail', async () => {
    expect(await (await run('&dry=1')).json()).toMatchObject({ resumed: { filled: 18, measured: 20 }, resumedMailed: false });
    expect(m.mail).not.toHaveBeenCalled();
  });
  it('ein gescheiterter Versand macht den Lauf rot', async () => {
    m.mail.mockResolvedValue(false);
    expect((await run()).status).toBe(502);
  });
});
