'use client';

/**
 * AdSlot: ein manueller AdSense-Block. Lebenszyklus und Begründungen in
 * docs/ADS.md, kurz:
 *
 *   1. Block im Code freigegeben und Seite geeignet? Sonst rendert er nichts.
 *   2. Umgebung passt (echte Adresse, freigegebene Seite, keine Automation)?
 *   3. Warten auf echte Benutzung der Seite (waitForHumanUse).
 *   4. Server entscheidet: Schalter, Gerät, Konto, Bot-Schutz.
 *   5. Fläche in fester Größe reservieren, nur unterhalb des Bildes. Liegt
 *      die Stelle schon im Bild, entfällt die Anzeige: nichts springt.
 *   6. Erst kurz vor dem Bild Google-Skript laden und genau einmal
 *      initialisieren.
 *   7. Bleibt die Fläche leer, verschwindet sie nur, solange sie unterhalb
 *      des Bildes liegt; sonst bleibt ihr Platz stehen.
 *
 * Bis Schritt 5 steht nur ein leerer Anker im Dokument, vor Schritt 6 geht
 * keine Anfrage an Google. Kein automatisches Neuladen, kein Zeitgeber, der
 * eine Anzeige ohne Annäherung anfordert.
 */

import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import {
  adClientId, adsBuiltIn, adSlotId, adRelease, AD_UNITS, pickAdSize, type AdSize, type AdUnitKey,
} from '@/lib/ads/ad-units';
import { fetchAdDecision } from '@/lib/ads/decision';
import { clientBlockReason, readAdEnvironment } from '@/lib/ads/environment';
import { claimInitialisation, initialisationUsed, loadGoogleScript } from '@/lib/ads/google-script';
import { waitForHumanUse } from '@/lib/ads/human-gesture';
import type { AdBlockReason } from '@/lib/ads/reasons';
import { startAdView, type AdView } from '@/lib/ads/telemetry';
import { trackEvent } from '@/lib/analytics';

declare global {
  interface Window {
    adsbygoogle?: unknown[];
  }
}

/** Vorlauf vor dem unteren Bildrand, ab dem die Anzeige angefordert wird. */
export const NEAR_VIEWPORT_PX = 400;
/** So weit unter dem Bildrand muss die Stelle liegen, damit nichts springt. */
export const OFFSCREEN_MARGIN_PX = 80;
/** So lange gilt ein Ja des Servers, danach fragt der Block vor dem Laden neu. */
export const DECISION_TTL_MS = 2 * 60_000;
/** Ab dieser Nähe zum Bild machen schwebende Leisten Platz (globals.css). */
export const CLEARANCE_PX = 160;

export interface AdSlotProps {
  unit: AdUnitKey;
  /**
   * Trägt diese Seite genug Inhalt für Werbung? Entscheidet die Seite auf dem
   * Server (dünne, geschlossene oder vergangene Einträge: false).
   */
  eligible?: boolean;
  tone?: 'dark' | 'light';
}

export function AdSlot({ unit, eligible = true, tone = 'dark' }: AdSlotProps) {
  if (!eligible || !AD_UNITS[unit].released || !adsBuiltIn() || adSlotId(unit) === '') return null;
  return <SlotForPath unit={unit} tone={tone} />;
}

/**
 * Jeder Pfad ist ein eigener Seitenaufruf. Öffnet sich über einem Artikel das
 * Event-Fenster, wechselt nur die Adresse: der `key` verwirft dann Fläche,
 * Entscheidung und Beobachter, statt sie auf die fremde Adresse mitzunehmen.
 */
function SlotForPath(props: { unit: AdUnitKey; tone: 'dark' | 'light' }) {
  const pathname = usePathname();
  return <ReleasedAdSlot key={pathname} {...props} />;
}

function belowViewport(el: HTMLElement): boolean {
  return el.getBoundingClientRect().top >= window.innerHeight + OFFSCREEN_MARGIN_PX;
}

function ReleasedAdSlot({ unit, tone }: { unit: AdUnitKey; tone: 'dark' | 'light' }) {
  const anchorRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<AdView | null>(null);
  const decidedAt = useRef(0);
  const [size, setSize] = useState<AdSize | null>(null);
  const [near, setNear] = useState(false);
  const [empty, setEmpty] = useState(false);

  // Schritte 2 bis 5: entscheiden und Fläche reservieren.
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const view = startAdView(unit);
    viewRef.current = view;

    const run = async () => {
      // Filter an und aus: die Anzeige dieses Dokuments ist vergeben. Ohne
      // diese Prüfung stünde eine leere Fläche mit „Anzeige" da.
      if (initialisationUsed(unit)) return;
      const blocked = clientBlockReason(unit, readAdEnvironment());
      if (blocked) {
        // Entwicklung, Vorschau und Einbettungen melden nichts.
        if (blocked === 'automation') view.set('nicht_faehig', { reason: blocked });
        return;
      }
      await waitForHumanUse(signal);
      const path = window.location.pathname;
      const decision = await fetchAdDecision(unit, path, signal);
      if (signal.aborted) return;
      view.config(decision.cfg);
      if (!decision.allowed) {
        view.set('nicht_faehig', { reason: decision.reason });
        return;
      }
      decidedAt.current = Date.now();
      view.set('faehig');
      const anchor = anchorRef.current;
      if (!anchor || !belowViewport(anchor)) {
        view.set('nicht_faehig', { reason: 'zu_spaet' });
        return;
      }
      const fitting = pickAdSize(
        unit, anchor.getBoundingClientRect().width, Math.min(window.screen.width, window.screen.height),
      );
      if (!fitting) {
        view.set('nicht_faehig', { reason: 'kein_platz' });
        return;
      }
      view.set('container', { size: `${fitting.width}x${fitting.height}` });
      setSize(fitting);
    };
    void run();

    const flush = () => view.flush();
    const onHidden = () => {
      if (document.visibilityState === 'hidden') view.flush();
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onHidden);
    return () => {
      controller.abort();
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onHidden);
      view.flush();
    };
  }, [unit]);

  // Schritt 6a: warten, bis die Fläche in Bildnähe kommt.
  useEffect(() => {
    const el = anchorRef.current;
    if (!size || !el) return;
    const controller = new AbortController();
    const { signal } = controller;
    const drop = (reason: AdBlockReason) => {
      viewRef.current?.set('nicht_faehig', { reason });
      setEmpty(true);
    };
    const start = async () => {
      // Zwischen Ja und Anzeige kann viel Zeit liegen (Tab blieb offen).
      const blocked = clientBlockReason(unit, readAdEnvironment());
      if (blocked) return drop(blocked);
      if (Date.now() - decidedAt.current > DECISION_TTL_MS) {
        const again = await fetchAdDecision(unit, window.location.pathname, signal, true);
        if (signal.aborted) return;
        if (!again.allowed) return drop(again.reason);
      }
      const ok = await loadGoogleScript();
      if (signal.aborted) return;
      if (ok) return setNear(true);
      viewRef.current?.set('skript_fehler');
      setEmpty(true);
    };
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting) || document.visibilityState !== 'visible') return;
      observer.disconnect();
      void start();
    }, { rootMargin: `0px 0px ${NEAR_VIEWPORT_PX}px 0px` });
    observer.observe(el);
    return () => {
      controller.abort();
      observer.disconnect();
    };
  }, [size, unit]);

  // Schritt 6b: genau einmal initialisieren, dann den Status beobachten.
  useEffect(() => {
    const ins = anchorRef.current?.querySelector('ins');
    const view = viewRef.current;
    if (!near || !ins || !view) return;
    const readStatus = () => {
      const status = ins.getAttribute('data-ad-status');
      if (status === 'filled') view.set('gefuellt');
      if (status === 'unfilled' || status === 'unfill-optimized') view.set('leer');
      // „unfill-optimized" füllt Google selbst, die Fläche bleibt.
      if (status === 'unfilled') setEmpty(true);
    };
    const observer = new MutationObserver(readStatus);
    observer.observe(ins, { attributes: true, attributeFilter: ['data-ad-status'] });
    if (!claimInitialisation(unit)) {
      view.set('doppelt');
      return () => observer.disconnect();
    }
    view.set('versucht');
    try {
      (window.adsbygoogle = window.adsbygoogle ?? []).push({});
      // Eigener Versuch, keine Google-Anfrage (docs/ADS.md, Begriffe).
      trackEvent('ad_request', { slot: adSlotId(unit), unit, rel: adRelease() });
    } catch {
      view.set('init_fehler');
    }
    readStatus();
    return () => observer.disconnect();
  }, [near, unit]);

  // Solange die Fläche in Bildnähe ist, blendet globals.css schwebende
  // Leisten mit Knöpfen aus, damit niemand daneben auf die Anzeige tippt.
  // Der Vorlauf sorgt dafür, dass die Leiste weg ist, bevor die Anzeige
  // unter ihr ankommt.
  useEffect(() => {
    const el = anchorRef.current;
    if (!size || !el) return;
    const root = document.documentElement;
    const observer = new IntersectionObserver((entries) => {
      root.toggleAttribute('data-ad-near', entries[entries.length - 1].isIntersecting);
    }, { rootMargin: `${CLEARANCE_PX}px 0px` });
    observer.observe(el);
    return () => {
      observer.disconnect();
      root.removeAttribute('data-ad-near');
    };
  }, [size]);

  // Schritt 7: leere Fläche nur entfernen, solange sie niemand sieht.
  useEffect(() => {
    if (empty && anchorRef.current && belowViewport(anchorRef.current)) setSize(null);
  }, [empty]);

  const labelColor = tone === 'dark' ? 'text-white/60' : 'text-gray-500';

  return (
    <div ref={anchorRef} data-ad-anchor={unit}>
      {size && (
        <div
          role="complementary"
          aria-label="Werbung"
          aria-hidden={empty || undefined}
          // 80 px Abstand zum nächsten antippbaren Element, oben und unten.
          className="py-20 text-center"
          data-ad-container={unit}
        >
          <p className={`mb-2 h-4 text-[11px] leading-4 ${labelColor} ${empty ? 'invisible' : ''}`}>Anzeige</p>
          {/* Feste Höhe, bevor Google etwas lädt; nichts wird beschnitten. */}
          <div className="mx-auto" style={{ width: size.width, height: size.height }}>
            {near && (
              <ins
                className="adsbygoogle"
                style={{ display: 'inline-block', width: size.width, height: size.height }}
                data-ad-client={adClientId()}
                data-ad-slot={adSlotId(unit)}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
