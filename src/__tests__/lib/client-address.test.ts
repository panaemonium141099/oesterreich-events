import { describe, expect, it } from 'vitest';
import { clientAddress } from '@/lib/client-address';

const from = (xff?: string) => clientAddress(new Headers(xff ? { 'x-forwarded-for': xff } : {}));

describe('clientAddress', () => {
  it('nimmt den Eintrag, den Cloudflare anhängt, nie den mitgeschickten', () => {
    expect(from('198.51.100.7, 172.70.0.1')).toBe('198.51.100.7');
    expect(from('1.2.3.4, 198.51.100.7, 172.70.0.1')).toBe('198.51.100.7');
  });
  it('ohne Proxy davor gilt der einzige Eintrag', () => {
    expect(from('198.51.100.7')).toBe('198.51.100.7');
    expect(from()).toBe('unknown');
  });
});
