/**
 * Tägliche Prüfung der Werbeintegration auf Basis der Tagessummen (ad_daily).
 *
 * Pur. Die Schwellen kommen aus `ops_private_config` (Schlüssel 'ads_monitor'),
 * nie aus diesem öffentlichen Repo. Sie sind interne Hinweise, keine Grenzen
 * von Google. Kleine Stichproben lösen nichts aus.
 *
 * Alle Zahlen sind eigene Beobachtungen: ein „Versuch" ist unsere
 * Initialisierung, keine Google-Anfrage und keine Impression.
 */

import type { AdFlags } from './server/settings';

export interface AdDailyRow {
  day: string;
  site: string;
  page_type: string;
  country: string;
  config_id: number;
  bot_class: string;
  pageviews: number;
  init_attempts: number;
  ad_views: number;
  states: Record<string, number>;
  reasons: Record<string, number>;
}

export interface MonitorThresholds {
  /** Vergleichstage vor dem geprüften Tag. */
  baselineDays: number;
  minPageviews: number;
  minAttempts: number;
  /** Faktor gegen den Median, ab dem Seitenaufrufe oder Versuche auffallen. */
  spikeFactor: number;
  waveShare: number;
  abroadAttemptShare: number;
  minFillRate: number;
  scriptErrorShare: number;
  decisionErrorShare: number;
  misplacedAttempts: number;
}

const THRESHOLD_KEYS: ReadonlyArray<keyof MonitorThresholds> = [
  'baselineDays', 'minPageviews', 'minAttempts', 'spikeFactor', 'waveShare', 'abroadAttemptShare',
  'minFillRate', 'scriptErrorShare', 'decisionErrorShare', 'misplacedAttempts',
];

export function parseThresholds(raw: unknown): MonitorThresholds | null {
  const src = (raw ?? {}) as Record<string, unknown>;
  const ok = THRESHOLD_KEYS.every((k) => typeof src[k] === 'number' && Number.isFinite(src[k]) && (src[k] as number) >= (k === 'misplacedAttempts' ? 0 : Number.MIN_VALUE));
  return ok ? (src as unknown as MonitorThresholds) : null;
}

export interface MonitorWarning {
  id: string;
  severity: 'hinweis' | 'warnung';
  day: string;
  area: string;
  metric: string;
  value: string;
  comparison: string;
  deviation: string;
  sample: string;
  explanation: string;
  action: string;
}

const HOME = new Set(['AT', 'DE', 'CH']);

function sum(rows: AdDailyRow[], pick: (r: AdDailyRow) => number): number {
  return rows.reduce((total, r) => total + pick(r), 0);
}

export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

const pct = (part: number, whole: number) => (whole > 0 ? `${Math.round((100 * part) / whole)} %` : 'keine Daten');

export interface MonitorContext {
  /** Schalter je Zeile aus ad_config_versions: jede Zahl zählt gegen die Schalter ihrer Zeit. */
  flagsById: ReadonlyMap<number, AdFlags>;
  /** Google schränkte laut Eintrag an diesem Tag ein: wenig Auslieferung ist dann erwartet. */
  accountLimited: boolean;
  /** Stunden seit dem letzten vollständigen Lauf des Traffic-Audits, null: nie. */
  auditAgeHours: number | null;
}

/** Galt am Tag (UTC-Tagesende als Grenze) zeitweise eine Einschränkung? */
export function limitedOn(day: string, versions: ReadonlyArray<{ valid_from: string; account: unknown }>): boolean {
  const start = Date.parse(`${day}T00:00:00Z`);
  const end = start + 86_400_000;
  const known = versions
    .map((v) => ({ at: Date.parse(v.valid_from), limited: (v.account as { limit?: unknown } | null)?.limit === 'eingeschraenkt' }))
    .filter((v) => v.at < end)
    .sort((a, b) => a.at - b.at);
  const before = known.filter((v) => v.at <= start).at(-1);
  return [before, ...known.filter((v) => v.at > start)].some((v) => v?.limited === true);
}

/** Der Audit läuft alle zwei Stunden. */
const AUDIT_MAX_AGE_HOURS = 6;

export function evaluateAds(
  rows: AdDailyRow[], day: string, context: MonitorContext, t: MonitorThresholds,
): MonitorWarning[] {
  const today = rows.filter((r) => r.day === day && r.site === 'AT');
  const before = rows.filter((r) => r.day < day && r.site === 'AT');
  const warnings: MonitorWarning[] = [];
  const add = (w: Omit<MonitorWarning, 'day'>) => warnings.push({ day, ...w });

  if (context.auditAgeHours === null || context.auditAgeHours > AUDIT_MAX_AGE_HOURS) {
    add({
      id: 'audit', severity: 'warnung', area: 'Bot-Abwehr', metric: 'Letzter Lauf des Traffic-Audits',
      value: context.auditAgeHours === null ? 'nie' : `vor ${Math.round(context.auditAgeHours)} Stunden`,
      comparison: 'alle zwei Stunden', deviation: 'ausgefallen', sample: 'entfällt',
      explanation: 'Der Timer steht oder das Skript bricht ab. Neue Wellen bleiben unerkannt, bekannte Einträge laufen ab.',
      action: 'Auf dem Server: systemctl status lt-traffic-audit, dann /var/log/lt-traffic-audit.log.',
    });
  }

  if (today.length === 0) {
    add({
      id: 'keine_daten', severity: 'warnung', area: 'Tagessummen', metric: 'Zeilen in ad_daily', value: '0',
      comparison: 'jeder Tag hat Zeilen', deviation: 'kompletter Ausfall', sample: 'entfällt',
      explanation: 'Der nächtliche Datenbank-Job rollup-ads-daily lief nicht, oder es kamen keine Seitenaufrufe an.',
      action: 'cron.job_run_details prüfen. Die Rohdaten reichen 90 Tage zurück, der Tag lässt sich nachrechnen.',
    });
    return warnings;
  }

  const byDay = (pick: (r: AdDailyRow) => number, filter: (r: AdDailyRow) => boolean = () => true) => {
    const totals = new Map<string, number>();
    for (const r of before) totals.set(r.day, (totals.get(r.day) ?? 0) + (filter(r) ? pick(r) : 0));
    return [...totals.values()];
  };

  // 1. Werbung, wo keine sein darf. Kein Vergleich nötig, der Sollwert ist null.
  const adPages = (r: AdDailyRow) => {
    const flags = context.flagsById.get(r.config_id);
    return flags?.global === true && flags.units[r.page_type as keyof AdFlags['units']] === true;
  };
  const misplaced = sum(today.filter((r) => !adPages(r)), (r) => r.init_attempts);
  if (misplaced > t.misplacedAttempts) {
    add({
      id: 'falsche_seite', severity: 'warnung', area: 'Positivliste', metric: 'Versuche auf ausgeschalteten Seitentypen',
      value: String(misplaced), comparison: 'Sollwert 0', deviation: `+${misplaced}`, sample: `${misplaced} Versuche`,
      explanation: 'Browser mit einem alten Bundle kurz nach einem Deploy, offene Seiten in den ersten Minuten nach dem Ausschalten, sonst ein Fehler in der Positivliste.',
      action: 'Hält es länger als einen Tag nach dem letzten Deploy an: Werbung unter /admin/werbung ausschalten.',
    });
  }

  // 2. Seitenaufrufe insgesamt.
  const views = sum(today, (r) => r.pageviews);
  const viewsBase = median(byDay((r) => r.pageviews));
  if (views >= t.minPageviews && viewsBase > 0 && views > viewsBase * t.spikeFactor) {
    add({
      id: 'traffic_sprung', severity: 'hinweis', area: 'Traffic', metric: 'Seitenaufrufe', value: String(views),
      comparison: `Median ${Math.round(viewsBase)}`, deviation: `Faktor ${(views / viewsBase).toFixed(1)}`,
      sample: `${views} Aufrufe`,
      explanation: 'Ein gut laufender Beitrag, eine Saisonspitze oder eine Bot-Welle.',
      action: 'Traffic-Audit desselben Tages lesen: Kennung, Land und Folgeseiten trennen Menschen von Bots.',
    });
  }

  // 3. Anteil erkannter Wellen.
  const wave = sum(today.filter((r) => r.bot_class === 'welle'), (r) => r.pageviews);
  if (views >= t.minPageviews && wave / views > t.waveShare) {
    add({
      id: 'welle', severity: 'warnung', area: 'Bot-Abwehr', metric: 'Anteil erkannter Bot-Wellen an den Seitenaufrufen',
      value: pct(wave, views), comparison: `Median ${pct(median(byDay((r) => r.pageviews, (r) => r.bot_class === 'welle')), viewsBase)}`,
      deviation: `${wave} Aufrufe`, sample: `${views} Aufrufe`,
      explanation: 'Eine Welle kommt trotz Cloudflare-Regel an oder wurde gerade erst erkannt.',
      action: 'Prüfen, ob die auto-Regel die Kennung führt. Werbung ist für sie bereits aus.',
    });
  }

  // 4. Versuche, die von Bots stammen.
  const botAttempts = sum(today.filter((r) => r.bot_class !== 'unauffaellig'), (r) => r.init_attempts);
  const attempts = sum(today, (r) => r.init_attempts);
  if (attempts >= t.minAttempts && botAttempts / attempts > t.waveShare) {
    add({
      id: 'bot_versuche', severity: 'warnung', area: 'Bot-Abwehr', metric: 'Versuche aus Bot-Kennungen',
      value: `${botAttempts} (${pct(botAttempts, attempts)})`, comparison: 'Sollwert nahe 0', deviation: `+${botAttempts}`,
      sample: `${attempts} Versuche`,
      explanation: 'Vor der Erkennung einer neuen Welle kommen einzelne Versuche durch.',
      action: 'Hält es am Folgetag an: Kennung in traffic_signatures prüfen, notfalls Werbung ausschalten.',
    });
  }

  // 5. Versuche je Aufruf einer Werbeseite.
  const pageViews = sum(today.filter(adPages), (r) => r.pageviews);
  const rate = pageViews > 0 ? sum(today.filter(adPages), (r) => r.init_attempts) / pageViews : 0;
  const basePv = sum(before.filter(adPages), (r) => r.pageviews);
  const baseRate = basePv > 0 ? sum(before.filter(adPages), (r) => r.init_attempts) / basePv : 0;
  if (attempts >= t.minAttempts && baseRate > 0 && rate > baseRate * t.spikeFactor) {
    add({
      id: 'versuche_je_aufruf', severity: 'warnung', area: 'Initialisierung', metric: 'Versuche je Aufruf einer Werbeseite',
      value: rate.toFixed(2), comparison: `Vergleichstage ${baseRate.toFixed(2)}`,
      deviation: `Faktor ${(rate / baseRate).toFixed(1)}`, sample: `${pageViews} Aufrufe`,
      explanation: 'Mehrfache Initialisierung oder Verkehr, der gezielt Anzeigen lädt.',
      action: 'Deployment des Tages und Zustand „doppelt" in ad_daily prüfen.',
    });
  }

  const expected = baseRate * pageViews;
  if (expected >= t.minAttempts && rate * t.spikeFactor < baseRate) {
    add({
      id: 'einbruch', severity: 'hinweis', area: 'Initialisierung', metric: 'Versuche je Aufruf einer Werbeseite',
      value: rate.toFixed(2), comparison: `Vergleichstage ${baseRate.toFixed(2)}`,
      deviation: `rund ${Math.round(expected)} Versuche erwartet`, sample: `${pageViews} Aufrufe`,
      explanation: 'Nach einem Umbau oder einer strengeren Regel erwartet, sonst sagt eine Prüfung zu oft Nein.',
      action: 'In ad_daily die Spalte reasons ansehen: Welcher Grund ist gestiegen?',
    });
  }

  // 6. Versuche aus dem Ausland. Nur ein Hinweis: Auslandsbesucher sind willkommen.
  const abroad = sum(today.filter((r) => !HOME.has(r.country) && r.country !== '?'), (r) => r.init_attempts);
  if (attempts >= t.minAttempts && abroad / attempts > t.abroadAttemptShare) {
    add({
      id: 'ausland', severity: 'hinweis', area: 'Herkunft', metric: 'Versuche von außerhalb AT, DE und CH',
      value: pct(abroad, attempts), comparison: `intern erwartet höchstens ${pct(t.abroadAttemptShare, 1)}`,
      deviation: `${abroad} Versuche`, sample: `${attempts} Versuche`,
      explanation: 'Reisende, oder eine Welle, die noch keine Regel trifft.',
      action: 'Traffic-Audit lesen, Stufe G.',
    });
  }

  // 7. Gefüllt und leer, nur aus data-ad-status.
  const state = (name: string) => sum(today, (r) => r.states[name] ?? 0);
  const filled = state('gefuellt');
  const empty = state('leer');
  if (!context.accountLimited && filled + empty >= t.minAttempts && filled / (filled + empty) < t.minFillRate) {
    add({
      id: 'fuellung', severity: 'warnung', area: 'Auslieferung', metric: 'Anteil gefüllter Flächen',
      value: pct(filled, filled + empty), comparison: `intern erwartet mindestens ${pct(t.minFillRate, 1)}`,
      deviation: `${empty} leer`, sample: `${filled + empty} Flächen mit Status`,
      explanation: 'Google liefert wenig aus: aktive Einschränkung, fehlende Einwilligung oder wenig Nachfrage.',
      action: 'Startseite und Richtliniencenter im AdSense-Konto prüfen. Bei einem Hinweis den Ablauf in docs/ADS.md beginnen.',
    });
  }

  // 8. Technische Fehler.
  const adViews = sum(today, (r) => r.ad_views);
  const scriptErrors = state('skript_fehler');
  const reached = scriptErrors + state('versucht') + state('init_fehler') + state('doppelt') + filled + empty;
  if (reached >= t.minAttempts && scriptErrors / reached > t.scriptErrorShare) {
    add({
      id: 'skript', severity: 'hinweis', area: 'Google-Skript', metric: 'Skript nicht geladen',
      value: pct(scriptErrors, reached), comparison: `intern erwartet höchstens ${pct(t.scriptErrorShare, 1)}`,
      deviation: `${scriptErrors} Aufrufe`, sample: `${reached} Ladeversuche`,
      explanation: 'Werbeblocker sind normal; ein Sprung deutet auf die Content-Security-Policy oder eine Störung bei Google.',
      action: 'Browser-Konsole auf einer Blogseite prüfen, next.config.ts vergleichen.',
    });
  }
  const broken = state('init_fehler') + state('doppelt');
  if (broken > t.misplacedAttempts) {
    add({
      id: 'initialisierung', severity: broken >= t.minAttempts ? 'warnung' : 'hinweis', area: 'Initialisierung',
      metric: 'fehlgeschlagene oder verhinderte zweite Initialisierung', value: String(broken),
      comparison: 'Sollwert 0', deviation: `+${broken}`, sample: `${adViews} Messungen`,
      explanation: 'Der Schutz hat gegriffen. Häufungen zeigen einen Fehler im Lebenszyklus.',
      action: 'Mit dem Deployment des Tages vergleichen, Browsertest docs/ADS.md wiederholen.',
    });
  }
  const errors = sum(today, (r) => r.reasons.fehler ?? 0);
  if (adViews >= t.minAttempts && errors / adViews > t.decisionErrorShare) {
    add({
      id: 'entscheidung', severity: 'warnung', area: 'Werbeentscheidung', metric: 'Entscheidung nicht möglich',
      value: pct(errors, adViews), comparison: `intern erwartet höchstens ${pct(t.decisionErrorShare, 1)}`,
      deviation: `${errors} Aufrufe`, sample: `${adViews} Messungen`,
      explanation: '/api/me/ads antwortet nicht oder erreicht die Datenbank nicht. Es läuft dann keine Werbung.',
      action: 'Log des Containers nach [ads] und [api/me/ads] durchsuchen.',
    });
  }

  // 9. Die Messung selbst.
  if (pageViews >= t.minPageviews && adViews === 0) {
    add({
      id: 'messung', severity: 'warnung', area: 'Telemetrie', metric: 'Messungen ad_view', value: '0',
      comparison: `${pageViews} Aufrufe von Werbeseiten`, deviation: 'kompletter Ausfall', sample: `${pageViews} Aufrufe`,
      explanation: 'Die eigene Messung kommt nicht an. Alle übrigen Werte dieses Berichts sind dann nicht belastbar.',
      action: 'Auf einer Blogseite prüfen, ob /api/analytics ein ad_view erhält.',
    });
  }

  return warnings.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'warnung' ? -1 : 1));
}

export interface DeliveryResumed {
  day: string;
  filled: number;
  /** Flächen mit Status: gefüllt oder leer. */
  measured: number;
  /** Der letzte aussagekräftige Tag davor. */
  before: { day: string; filled: number; measured: number };
}

/**
 * Liefert Google wieder aus? Gemeldet wird nur der Wechsel: der Tag ist gut, der
 * letzte Tag davor mit genug Messungen war schwach. Der Hinweis im Konto taugt
 * dafür nicht, er verschwand im Dezember 2026, ohne dass mehr ausgeliefert wurde.
 */
export function deliveryResumed(rows: AdDailyRow[], day: string, t: MonitorThresholds): DeliveryResumed | null {
  const byDay = new Map<string, { filled: number; measured: number }>();
  for (const r of rows) {
    if (r.site !== 'AT' || r.day > day) continue;
    const d = byDay.get(r.day) ?? { filled: 0, measured: 0 };
    d.filled += r.states.gefuellt ?? 0;
    d.measured += (r.states.gefuellt ?? 0) + (r.states.leer ?? 0);
    byDay.set(r.day, d);
  }
  const days = [...byDay].map(([d, v]) => ({ day: d, ...v }))
    .filter((d) => d.measured >= t.minAttempts)
    .sort((a, b) => a.day.localeCompare(b.day));
  const good = (d: { filled: number; measured: number }) => d.filled / d.measured >= t.minFillRate;
  const today = days.at(-1);
  const before = days.at(-2);
  if (!today || !before || today.day !== day || !good(today) || good(before)) return null;
  return { ...today, before };
}

const germanDay = (day: string) => day.split('-').reverse().map(Number).join('.');

export function resumedHtml(r: DeliveryResumed): string {
  return `<p><b>Google liefert wieder Werbung aus.</b></p>
<p>Am ${germanDay(r.day)} waren ${pct(r.filled, r.measured)} der Anzeigenplätze gefüllt (${r.filled} von ${r.measured}).
Davor, am ${germanDay(r.before.day)}, waren es ${pct(r.before.filled, r.before.measured)} (${r.before.filled} von ${r.before.measured}).</p>
<p>Du musst nichts tun. Lass die Werbung am besten unverändert. Den Verlauf siehst du unter /admin/werbung, die Einnahmen im AdSense-Konto.</p>
<p>Das ist eine eigene Messung auf der Website, keine Mitteilung von Google.</p>`;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function warningsHtml(warnings: MonitorWarning[]): string {
  const line = (label: string, value: string) => `<br><b>${label}:</b> ${esc(value)}`;
  return warnings.map((w) => `<p><b>${w.severity === 'warnung' ? 'Warnung' : 'Hinweis'}: ${esc(w.metric)}</b>`
    + line('Tag', w.day) + line('Bereich', w.area) + line('Wert', w.value) + line('Vergleich', w.comparison)
    + line('Abweichung', w.deviation) + line('Stichprobe', w.sample) + line('Mögliche Erklärung', w.explanation)
    + line('Empfehlung', w.action) + '</p>').join('\n')
    + '<p>Alle Werte sind eigene Messungen und interne Hinweise, keine Grenzwerte von Google.</p>';
}
