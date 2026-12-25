/**
 * Stufe einer Einzelmarkierung: ganz nah eine Karte mit Bild, sonst ein
 * Schild mit Uhrzeit oder Datum, ohne Platz oder Beschriftung ein Punkt.
 * Vergeben nach Vorrang, damit sich Karten und Schilder nie überdecken. Pur.
 */

export type MarkerStage = 'card' | 'pill' | 'dot';

/** Ab dieser Zoomstufe haben Karten mit Bild Platz. */
export const CARD_ZOOM = 15;

export interface MarkerSpot {
  id: string;
  /** Position auf dem Schirm. */
  x: number;
  y: number;
  /** Beschriftung bekannt (Titel geladen). */
  titled: boolean;
  /** Uhrzeit oder Datum bekannt. */
  labelled: boolean;
  /** Anzeigen und die Auswahl zuerst. */
  rank: number;
  /** Anzeigen dürfen auf jeder Stufe Karte sein. */
  promoted?: boolean;
}

type Box = [left: number, top: number, right: number, bottom: number];

const box = (s: MarkerSpot, stage: MarkerStage): Box =>
  stage === 'card' ? [s.x - 94, s.y - 72, s.x + 94, s.y]
    : stage === 'pill' ? [s.x - 34, s.y - 17, s.x + 34, s.y + 17]
      : [s.x - 10, s.y - 10, s.x + 10, s.y + 10];

const hits = (a: Box, b: Box) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

export function markerStages(spots: MarkerSpot[], zoom: number): Map<string, MarkerStage> {
  const out = new Map<string, MarkerStage>();
  const taken: Box[] = [];
  const order = [...spots].sort((a, b) => b.rank - a.rank || (a.id < b.id ? -1 : 1));
  for (const s of order) {
    const options: MarkerStage[] = [];
    if (s.titled && (zoom >= CARD_ZOOM || s.promoted)) options.push('card');
    if (s.labelled) options.push('pill');
    const stage = options.find((o) => !taken.some((t) => hits(box(s, o), t))) ?? 'dot';
    taken.push(box(s, stage));
    out.set(s.id, stage);
  }
  return out;
}
