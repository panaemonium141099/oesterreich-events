// Filter der App an /api/events: mehrere Kategorien und „In meiner Nähe“.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { radiusBbox, radiusOrClause } from '@/lib/geo/radius-filter';

vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://test.supabase.co');
vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-service-role-key');

function createChainableQuery(resolvedValue: { data: unknown; error: unknown; count?: number }) {
  const builder: Record<string, ReturnType<typeof vi.fn>> = {};
  for (const method of ['select', 'eq', 'gte', 'lte', 'in', 'or', 'not', 'order', 'limit', 'range', 'overlaps', 'ilike']) {
    builder[method] = vi.fn().mockImplementation(() => builder);
  }
  builder.then = vi.fn().mockImplementation((onFulfilled?: (value: unknown) => unknown) =>
    Promise.resolve(resolvedValue).then(onFulfilled),
  );
  return builder;
}

const mockFrom = vi.fn();
vi.mock('@supabase/supabase-js', () => ({
  createClient: vi.fn(() => ({ from: mockFrom, rpc: vi.fn() })),
}));

const { GET } = await import('@/app/api/events/route');

function request(params: Record<string, string>): NextRequest {
  const url = new URL('http://localhost:3000/api/events');
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return new NextRequest(url);
}

describe('GET /api/events: mehrere Kategorien', () => {
  beforeEach(() => vi.clearAllMocks());

  it('filtert mit categories auf jede der genannten Kategorien und zählt mit', async () => {
    const query = createChainableQuery({ data: [], error: null, count: 7 });
    mockFrom.mockReturnValue(query);

    const response = await GET(request({ categories: 'Musik, Sport & Bewegung', bundesland: 'all' }));

    expect(query.in).toHaveBeenCalledWith('category', ['Musik', 'Sport & Bewegung']);
    expect(query.select.mock.calls[0][1]).toEqual({ count: 'exact' });
    expect((await response.json()).total).toBe(7);
  });

  it('categories geht einer einzelnen category vor', async () => {
    const query = createChainableQuery({ data: [], error: null, count: 0 });
    mockFrom.mockReturnValue(query);

    await GET(request({ category: 'Musik', categories: 'Märkte & Feste,Musik' }));

    expect(query.in).toHaveBeenCalledWith('category', ['Märkte & Feste', 'Musik']);
    expect(query.eq.mock.calls.some(([column]) => column === 'category')).toBe(false);
  });
});

describe('GET /api/events: In meiner Nähe', () => {
  beforeEach(() => vi.clearAllMocks());

  const near = { lat: 47.071, lng: 15.439, km: 10 };

  it('setzt das Rechteck um den Kreis und die Streifen als or-Filter', async () => {
    const query = createChainableQuery({ data: [], error: null, count: 3 });
    mockFrom.mockReturnValue(query);

    const response = await GET(request({ near: '47.0710,15.4390', radius: '10', bundesland: 'all' }));

    const [south, west, north, east] = radiusBbox(near);
    expect(query.gte).toHaveBeenCalledWith('latitude', south);
    expect(query.lte).toHaveBeenCalledWith('latitude', north);
    expect(query.gte).toHaveBeenCalledWith('longitude', west);
    expect(query.lte).toHaveBeenCalledWith('longitude', east);
    expect(query.or).toHaveBeenCalledWith(radiusOrClause(near));
    // Die Zahl kommt mit, damit Liste und Vorschau im Filter dasselbe sagen.
    expect(query.select.mock.calls[0][1]).toEqual({ count: 'exact' });
    expect((await response.json()).total).toBe(3);
  });

  it('gilt auch für countOnly', async () => {
    const query = createChainableQuery({ data: null, error: null, count: 12 });
    mockFrom.mockReturnValue(query);

    const response = await GET(request({ near: '47.071,15.439', radius: '10', countOnly: 'true' }));

    expect(query.or).toHaveBeenCalledWith(radiusOrClause(near));
    expect(await response.json()).toEqual({ total: 12 });
  });

  it('geht einem bbox vor und rundet den Standort auf drei Stellen', async () => {
    const query = createChainableQuery({ data: [], error: null, count: 0 });
    mockFrom.mockReturnValue(query);

    await GET(request({ near: '47.07104999,15.43895111', radius: '10', bbox: '46,9,49,17' }));

    expect(query.gte).not.toHaveBeenCalledWith('latitude', 46);
    expect(query.or).toHaveBeenCalledWith(radiusOrClause(near));
  });

  it('ignoriert ein kaputtes near und lässt den bbox gelten', async () => {
    const query = createChainableQuery({ data: [], error: null, count: 0 });
    mockFrom.mockReturnValue(query);

    await GET(request({ near: 'graz', radius: '10', bbox: '46,9,49,17' }));

    expect(query.gte).toHaveBeenCalledWith('latitude', 46);
    expect(query.or).not.toHaveBeenCalled();
  });
});
