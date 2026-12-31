/**
 * GET /api/cron/ads-monitor: prüft die Tagessummen der Werbung vom Vortag und
 * mailt dem Betreiber, wenn etwas auffällt (Regeln: src/lib/ads/monitor.ts,
 * Ablauf bei einer Einschränkung: docs/ADS.md). Liefert Google nach schwachen
 * Tagen wieder aus, geht dafür eine eigene Mail hinaus.
 *
 * Timer `lt-cron@ads-monitor` auf dem Server, täglich nach der Tagessumme.
 * ?day=YYYY-MM-DD prüft einen anderen Tag, ?dry=1 schickt keine Mail.
 */

import { NextRequest, NextResponse } from 'next/server';
import { adsServiceClient, parseFlags, type AdFlags } from '@/lib/ads/server/settings';
import { deliveryResumed, evaluateAds, limitedOn, parseThresholds, resumedHtml, warningsHtml, type AdDailyRow } from '@/lib/ads/monitor';
import { fetchAllRows } from '@/lib/db/fetch-all';
import { notifyOperator } from '@/lib/notify-operator';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const DAY_MS = 24 * 60 * 60 * 1000;

function viennaDay(at: Date): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Vienna' }).format(at);
}

function addDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T12:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
}

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const params = request.nextUrl.searchParams;
  const asked = params.get('day');
  const day = asked && /^\d{4}-\d{2}-\d{2}$/.test(asked) ? asked : addDays(viennaDay(new Date()), -1);
  const dry = params.get('dry') === '1';

  try {
    const db = adsServiceClient();
    if (!db) throw new Error('SUPABASE_SERVICE_ROLE_KEY fehlt');
    const { data: config, error } = await db.from('ops_private_config').select('value').eq('key', 'ads_monitor').maybeSingle();
    if (error) throw new Error(error.message);
    const thresholds = parseThresholds(config?.value);
    if (!thresholds) throw new Error("ops_private_config 'ads_monitor' fehlt oder ist unvollständig");

    const [versions, audit] = await Promise.all([
      fetchAllRows<{ id: number; flags: unknown; account: unknown; valid_from: string }>((from, to) => db.from('ad_config_versions').select('id, flags, account, valid_from').order('id').range(from, to)),
      db.from('ops_private_config').select('updated_at').eq('key', 'traffic_audit_lauf').maybeSingle(),
    ]);
    if (audit.error) throw new Error(audit.error.message);
    const flagsById = new Map<number, AdFlags>(versions.map((v) => [Number(v.id), parseFlags(v.flags)]));
    const auditAgeHours = audit.data ? (Date.now() - Date.parse(audit.data.updated_at as string)) / 3_600_000 : null;
    const rows = await fetchAllRows<AdDailyRow>((from, to) => db
      .from('ad_daily')
      .select('day, site, page_type, config_id, country, bot_class, pageviews, init_attempts, ad_views, states, reasons')
      .gte('day', addDays(day, -thresholds.baselineDays)).lte('day', day)
      .order('day').order('site').order('page_type').order('config_id').order('release')
      .order('device').order('country').order('source').order('bot_class')
      .range(from, to));

    const warnings = evaluateAds(rows, day, { flagsById, accountLimited: limitedOn(day, versions), auditAgeHours }, thresholds);
    const resumed = deliveryResumed(rows, day, thresholds);
    let resumedMailed = false;
    if (resumed && !dry) {
      resumedMailed = await notifyOperator({
        context: `ads-ausgeliefert:${day}`,
        subject: 'Google liefert wieder Werbung aus',
        html: resumedHtml(resumed),
      });
    }
    let mailed = false;
    if (warnings.length > 0 && !dry) {
      const serious = warnings.filter((w) => w.severity === 'warnung').length;
      mailed = await notifyOperator({
        context: `ads-monitor:${day}`,
        subject: `Werbung ${day}: ${serious} Warnungen, ${warnings.length - serious} Hinweise`,
        html: warningsHtml(warnings),
      });
    }
    if (!dry && ((resumed && !resumedMailed) || (warnings.length > 0 && !mailed))) {
      return NextResponse.json({ error: 'Mail nicht zugestellt', day, mailed, warnings, resumed, resumedMailed }, { status: 502 });
    }
    return NextResponse.json({ ok: true, day, mailed, warnings, resumed, resumedMailed });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[ads-monitor]', message);
    if (!dry) {
      await notifyOperator({
        context: `ads-monitor-fehler:${day}`,
        subject: 'Werbe-Überwachung ausgefallen',
        html: `<p>Der Tageslauf für ${day} ist gescheitert. Details stehen im Server-Log unter [ads-monitor].</p>`,
      });
    }
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
