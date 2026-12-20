/**
 * EventPageAd — die Anzeige der Event-Vollseite (2026-12-20).
 *
 * Zwei Regeln an einer Stelle, beide aus der dritten AdSense-Einschraenkung
 * (15.12.2026, MASTERPLAN §3.14, Nachtrag 2026-12-20):
 *
 *   1. Termin vorbei: keine Anzeige und kein AdSense-Skript. 45 % der
 *      Anzeigen-Abrufe der Eventseiten lagen auf vergangenen Terminen, die
 *      Seite hat dort keinen eigenen naechsten Schritt mehr.
 *   2. Sonst steht die Flaeche am Seitenende, nach den aehnlichen Events,
 *      Touren, Aktivitaeten und Unterkuenften. Direkt unter der
 *      Quellenangabe (01.12. bis 20.12.2026) wurde sie haeufiger geklickt
 *      als der Ticket-Knopf.
 *
 * Server-Komponente: `isPast` kommt aus der Seite.
 */

import { AdSlot } from '@/components/Ads/AdSlot';
import { NoAdsOnPage } from '@/components/Ads/NoAdsOnPage';

export function EventPageAd({ isPast, slot }: { isPast: boolean; slot: string }) {
  if (isPast) return <NoAdsOnPage />;
  return (
    <div className="max-w-[1180px] mx-auto px-5 md:px-14 pb-10">
      <AdSlot slot={slot} minHeight={250} tone="dark" />
    </div>
  );
}
