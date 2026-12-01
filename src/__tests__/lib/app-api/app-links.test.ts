import { describe, expect, it } from 'vitest';
import { androidFingerprints, appleAppSiteAssociation, assetLinks } from '@/lib/app-api/app-links';

const FP = 'AB:'.repeat(31) + 'CD';

describe('App-Links (.well-known)', () => {
  it('ohne Schlüssel keine Datei', () => {
    expect(assetLinks(androidFingerprints(undefined))).toBeNull();
    expect(appleAppSiteAssociation(undefined)).toBeNull();
    expect(appleAppSiteAssociation('kurz')).toBeNull();
  });

  it('Fingerabdrücke: mit und ohne Doppelpunkte, ungültige fallen weg', () => {
    const plain = 'ab'.repeat(31) + 'cd';
    expect(androidFingerprints(`${FP}, ${plain}, xyz`)).toEqual([FP, FP]);
  });

  it('assetlinks für das Paket der App', () => {
    expect(assetLinks([FP])).toEqual([{
      relation: ['delegate_permission/common.handle_all_urls'],
      target: { namespace: 'android_app', package_name: 'at.lasstreffen.app', sha256_cert_fingerprints: [FP] },
    }]);
  });

  it('apple-app-site-association mit Team-ID und Pfaden, auch unter /en', () => {
    const aasa = appleAppSiteAssociation('abcde12345')!;
    expect(aasa.applinks.details[0].appIDs).toEqual(['ABCDE12345.at.lasstreffen.app']);
    const paths = aasa.applinks.details[0].components.map(c => c['/']);
    expect(paths).toContain('/join/*');
    expect(paths).toContain('/en/events/*');
  });
});
