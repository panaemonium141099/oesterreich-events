// Smart-Suche: einzelne erkannte Angaben entfernen (`without`), durch die
// ganze Suche hindurch: Filter, Signale und die Chips, die daraus entstehen.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildUnderstoodChips } from '@/components/Discover/v4/smart-chips';

vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://test.supabase.co');
vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-service-role-key');
vi.stubEnv('OPENAI_API_KEY', '');

function createChainableQuery(resolvedValue: { data: unknown; error: unknown }) {
  const builder: Record<string, ReturnType<typeof vi.fn>> = {};
  for (const m of ['select', 'eq', 'in', 'gte', 'lte', 'or', 'order', 'limit', 'ilike', 'not', 'overlaps']) {
    builder[m] = vi.fn().mockImplementation(() => builder);
  }
  builder.then = vi.fn().mockImplementation((onFulfilled?: (v: unknown) => unknown) =>
    Promise.resolve(resolvedValue).then(onFulfilled),
  );
  return builder;
}

const mockFrom = vi.fn();
const mockRpc = vi.fn();
vi.mock('@supabase/supabase-js', () => ({
  createClient: vi.fn(() => ({ from: mockFrom, rpc: mockRpc })),
}));

const mockGenerateContent = vi.fn();
vi.mock('@google/genai', () => ({
  GoogleGenAI: class {
    models = { generateContent: mockGenerateContent };
  },
  Type: { OBJECT: 'OBJECT', ARRAY: 'ARRAY', STRING: 'STRING' },
}));

let runSmartSearch: typeof import('@/lib/search/smart-search').runSmartSearch;

const QUERY = 'konzert am samstag in graz günstig';
const chipKeys = (parsed: Parameters<typeof buildUnderstoodChips>[0]) => buildUnderstoodChips(parsed).map(c => c.key);

beforeEach(async () => {
  vi.resetModules();
  ({ runSmartSearch } = await import('@/lib/search/smart-search'));
  vi.clearAllMocks();
  vi.stubEnv('GEMINI_API_KEY', '');
  mockRpc.mockResolvedValue({ data: [], error: null });
  mockFrom.mockReturnValue(createChainableQuery({ data: [], error: null }));
});

describe('runSmartSearch mit without', () => {
  it('liest ohne without Zeitraum, Preis und Ort aus der Anfrage', async () => {
    const { parsed } = await runSmartSearch(QUERY, 10);
    expect(parsed.before_date).not.toBeNull();
    expect(parsed.max_price_tier).toBe('günstig');
    expect(parsed.location_district ?? parsed.location_bundesland).toBeTruthy();
    expect(chipKeys(parsed)).toEqual(expect.arrayContaining(['date:weekday:samstag', 'price', 'ort']));
  });

  it('entfernt den Ort, lässt Zeitraum und Preis stehen', async () => {
    const { parsed, query } = await runSmartSearch(QUERY, 10, { without: ['ort'] });
    expect(query).toBe(QUERY);
    expect(parsed.location_district).toBeNull();
    expect(parsed.location_bundesland).toBeNull();
    expect(parsed.signals.some(s => s.startsWith('location:'))).toBe(false);
    expect(parsed.max_price_tier).toBe('günstig');
    expect(parsed.before_date).not.toBeNull();
    const keys = chipKeys(parsed);
    expect(keys).not.toContain('ort');
    expect(keys).toEqual(expect.arrayContaining(['date:weekday:samstag', 'price']));
  });

  it('entfernt den Zeitraum: gesucht wird wieder ab heute, ohne Ende', async () => {
    const { parsed } = await runSmartSearch(QUERY, 10, { without: ['date:weekday:samstag'] });
    expect(parsed.after_date).toBeNull();
    expect(parsed.before_date).toBeNull();
    expect(chipKeys(parsed).some(k => k.startsWith('date:'))).toBe(false);
    expect(chipKeys(parsed)).toEqual(expect.arrayContaining(['price', 'ort']));
  });

  it('entfernt den Preis', async () => {
    const { parsed } = await runSmartSearch(QUERY, 10, { without: ['price'] });
    expect(parsed.max_price_tier).toBeNull();
    expect(parsed.signals.some(s => s.startsWith('price:'))).toBe(false);
    expect(chipKeys(parsed)).not.toContain('price');
  });

  it('entfernt mehrere Angaben auf einmal', async () => {
    const { parsed } = await runSmartSearch(QUERY, 10, { without: ['ort', 'price', 'date:weekday:samstag'] });
    expect(chipKeys(parsed)).toEqual([]);
  });

  it('entfernt Indoor und Ausflugsziele', async () => {
    const full = await runSmartSearch('was tun bei regen in graz', 10);
    expect(chipKeys(full.parsed)).toEqual(expect.arrayContaining(['setting', 'content']));

    const dry = await runSmartSearch('was tun bei regen in graz', 10, { without: ['setting'] });
    expect(dry.parsed.signals).not.toContain('setting:indoor');

    const eventsOnly = await runSmartSearch('was tun bei regen in graz', 10, { without: ['content'] });
    expect(eventsOnly.parsed.content_types).toEqual(['event']);
    expect(chipKeys(eventsOnly.parsed)).not.toContain('content');
  });

  it('entfernt eine Kategorie aus der Deutung und fragt das Modell dafür nicht noch einmal', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'test-key');
    mockGenerateContent.mockResolvedValue({
      text: JSON.stringify({
        categories: ['Musik', 'Kultur & Bühne'],
        tags: [],
        audiences: [],
        occasions: [],
        vibes: [],
        searchTerms: [],
        location: null,
        contentTypes: ['event'],
      }),
    });

    const first = await runSmartSearch('irgendwas mit bühne und musik', 10);
    expect(mockGenerateContent).toHaveBeenCalledTimes(1);
    expect(first.parsed.signals).toEqual(expect.arrayContaining(['category:Musik', 'category:Kultur & Bühne']));

    const second = await runSmartSearch('irgendwas mit bühne und musik', 10, { without: ['category:Musik'] });
    expect(mockGenerateContent).toHaveBeenCalledTimes(1);
    expect(second.parsed.signals).toContain('category:Kultur & Bühne');
    expect(second.parsed.signals).not.toContain('category:Musik');

    // Die gemerkte Deutung bleibt unverändert: ohne without ist Musik wieder da.
    const third = await runSmartSearch('irgendwas mit bühne und musik', 10, { without: ['price'] });
    expect(third.parsed.signals).toContain('category:Musik');
  });
});
