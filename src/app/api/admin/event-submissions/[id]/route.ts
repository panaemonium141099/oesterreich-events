/**
 * PATCH /api/admin/event-submissions/[id]
 *
 * Freigabe, Ablehnung oder Zwischenspeichern eines Event-Inserats.
 *
 * Body:
 *   { action: 'approve', edits?: {...}, note?: string }
 *   { action: 'reject',  note?: string }
 *   { action: 'save',    edits?: {...} }
 *
 * `save` schreibt die Korrekturen in die Einreichung, ohne zu entscheiden:
 * das Inserat bleibt offen, nichts wird veröffentlicht, keine Mail.
 * So überlebt eine halb fertige Korrektur den Seitenwechsel.
 *
 * `edits` erlaubt es, Tippfehler und schiefe Ortsangaben VOR der
 * Veröffentlichung zu korrigieren — sonst wäre die Freigabe ein
 * Stempel und jede Korrektur ein zweiter Handgriff in /admin/events.
 * Die Korrekturen werden auch in die Einreichung zurückgeschrieben,
 * damit Liste und veröffentlichtes Event nicht auseinanderlaufen.
 *
 * Bei `approve` entsteht eine echte `events`-Zeile (siehe
 * src/lib/inserate/approve.ts). Erst wenn dieser Insert nachweislich
 * erfolgreich war, wird die Einreichung auf `approved` gesetzt —
 * supabase-js wirft bei Schreibfehlern nicht, ein ungeprüftes Ergebnis
 * hinterliesse ein "freigegebenes" Inserat ohne Veranstaltung.
 */

import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { requireAdminWithCaller } from '@/lib/supabase/require-admin';
import { buildEventRow, type ApprovableSubmission } from '@/lib/inserate/approve';
import { clean } from '@/lib/inserate/submission';
import { extractEdits, resolveSubmissionCoordinates } from '@/lib/inserate/review-input';
import { buildEventUrlV2 } from '@/lib/utils/slugify';
import { sendGenericEmail } from '@/lib/email';
import { escapeHtml } from '@/lib/utils/escape-html';
import { getSite } from '@/lib/site';
import { SITES } from '@/lib/site/sites';

export const dynamic = 'force-dynamic';

/**
 * Seite des Inserats: freigegeben wird im Admin von lasstreffen.at, das
 * Event eines Inserats von lasstreffen.de steht aber dort. Link und Gruß der
 * Mail an den Inserenten nennen deshalb die Seite des Inserats; nur für die
 * eigene Seite gilt eine gesetzte Adresse (lokal etwa http://localhost:3000).
 */
function siteOfSubmission(country: string | null | undefined): { url: string; brand: string; own: boolean } {
  const site = country === 'DE' ? SITES.DE : SITES.AT;
  const own = site.country === getSite().country;
  const configured = own ? process.env.NEXT_PUBLIC_SITE_URL : null;
  return { url: (configured || site.url).replace(/\/+$/, ''), brand: site.brand, own };
}

function getServiceClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminWithCaller();
  if ('error' in auth) return auth.error;
  const { caller } = auth;

  const { id } = await params;

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Ungültige Anfrage' }, { status: 400 });
  }

  const action = body.action;
  if (action !== 'approve' && action !== 'reject' && action !== 'save') {
    return NextResponse.json(
      { error: "action muss 'approve', 'reject' oder 'save' sein" },
      { status: 400 }
    );
  }

  const note = clean(body.note, 2000);
  const supabase = getServiceClient();

  const { data: submission, error: loadError } = await supabase
    .from('event_submissions')
    .select('*')
    .eq('id', id)
    .maybeSingle();

  if (loadError) {
    console.error('[admin/event-submissions] load failed:', loadError);
    return NextResponse.json({ error: 'Laden fehlgeschlagen' }, { status: 500 });
  }
  if (!submission) {
    return NextResponse.json({ error: 'Inserat nicht gefunden' }, { status: 404 });
  }
  if (submission.status !== 'pending') {
    return NextResponse.json(
      { error: `Inserat ist bereits ${submission.status === 'approved' ? 'freigegeben' : 'abgelehnt'}.` },
      { status: 409 }
    );
  }

  const reviewedAt = new Date().toISOString();

  // ── Zwischenspeichern ─────────────────────────────────────────────
  if (action === 'save') {
    const edits = extractEdits(body.edits);
    if (Object.keys(edits).length === 0) {
      return NextResponse.json({ error: 'Nichts zu speichern.' }, { status: 400 });
    }
    if ('title' in edits && (!edits.title || edits.title.trim().length < 3)) {
      return NextResponse.json({ error: 'Der Titel darf nicht leer sein.' }, { status: 400 });
    }

    const { error } = await supabase
      .from('event_submissions')
      .update(edits)
      .eq('id', id);

    if (error) {
      console.error('[admin/event-submissions] save failed:', error);
      return NextResponse.json({ error: 'Speichern fehlgeschlagen' }, { status: 500 });
    }
    return NextResponse.json({ ok: true, status: 'pending' });
  }

  // ── Ablehnen ──────────────────────────────────────────────────────
  if (action === 'reject') {
    const { error } = await supabase
      .from('event_submissions')
      .update({
        status: 'rejected',
        review_note: note,
        reviewed_by: caller.id,
        reviewed_at: reviewedAt,
      })
      .eq('id', id);

    if (error) {
      console.error('[admin/event-submissions] reject failed:', error);
      return NextResponse.json({ error: 'Ablehnung fehlgeschlagen' }, { status: 500 });
    }

    await notifySubmitter(submission.email, {
      subject: `Dein Inserat "${submission.title}"`,
      html: `
        <p>Hallo ${escapeHtml(submission.contact_name)},</p>
        <p>dein Inserat <strong>${escapeHtml(submission.title)}</strong> konnten wir leider
        nicht veröffentlichen.</p>
        ${note ? `<p><strong>Grund:</strong> ${escapeHtml(note)}</p>` : ''}
        <p>Wenn du meinst, dass das ein Irrtum ist, antworte einfach auf diese Nachricht.</p>
        <p>Viele Grüße<br>${escapeHtml(siteOfSubmission(submission.country).brand)}</p>
      `,
    });

    return NextResponse.json({ ok: true, status: 'rejected' });
  }

  // ── Freigeben ─────────────────────────────────────────────────────
  const edits = extractEdits(body.edits);
  const merged = { ...submission, ...edits } as ApprovableSubmission & {
    email: string;
    contact_name: string;
  };

  if (!merged.title || merged.title.trim().length < 3) {
    return NextResponse.json(
      { error: 'Der Titel darf nicht leer sein.' },
      { status: 400 }
    );
  }

  // Koordinaten aufloesen — dieselbe Logik wie die Vorschau-Route
  // (src/lib/inserate/review-input.ts): ohne sie ist das Event in Liste,
  // Karte und Suche unsichtbar.
  const { latitude, longitude, geocodedFrom, coordsPrecision, tried } =
    await resolveSubmissionCoordinates(merged);

  // Ohne Koordinaten wird NICHT veroeffentlicht, ausser der Admin besteht
  // ausdruecklich darauf (`force`). Sonst entstuende ein Event, das auf
  // 'published' steht und trotzdem nirgends auffindbar ist — der
  // schlechteste aller Zustaende, weil er wie ein Erfolg aussieht.
  // Die Adressfelder sind in derselben Maske editierbar; der Admin kann
  // korrigieren und sofort erneut freigeben.
  if (latitude === null && body.force !== true) {
    return NextResponse.json(
      {
        error:
          'Die Adresse liess sich nicht auf Koordinaten aufloesen. Ohne sie erscheint das Event weder in der Liste noch auf der Karte noch in der Suche. Bitte Adresse, PLZ und Ort pruefen und erneut freigeben.',
        needsCoordinates: true,
        tried,
      },
      { status: 422 }
    );
  }

  const eventRow = buildEventRow(merged, { latitude, longitude, coords_precision: coordsPrecision });

  const { data: createdEvent, error: insertError } = await supabase
    .from('events')
    .insert(eventRow)
    .select('id, slug, start_date, postal_code, address, bundesland, location_name')
    .single();

  if (insertError || !createdEvent) {
    console.error('[admin/event-submissions] event insert failed:', insertError);
    return NextResponse.json(
      { error: `Event konnte nicht angelegt werden: ${insertError?.message ?? 'unbekannter Fehler'}` },
      { status: 500 }
    );
  }

  const { error: updateError } = await supabase
    .from('event_submissions')
    .update({
      ...edits,
      status: 'approved',
      event_id: createdEvent.id,
      review_note: note,
      reviewed_by: caller.id,
      reviewed_at: reviewedAt,
    })
    .eq('id', id);

  if (updateError) {
    // Das Event steht bereits online. Die Einreichung bleibt auf
    // 'pending' — sichtbar als offener Posten, statt still zu scheitern.
    console.error('[admin/event-submissions] status update failed:', updateError);
    return NextResponse.json(
      {
        error:
          'Das Event wurde angelegt, der Status des Inserats konnte aber nicht gesetzt werden. Bitte erneut versuchen.',
        eventId: createdEvent.id,
      },
      { status: 500 }
    );
  }

  // Die sprechende Adresse baut jede Seite mit ihren eigenen Ortsdaten (PLZ
  // mit vier oder fünf Stellen): für ein Event der anderen Seite gilt die
  // Adresse über die ID, die dort auf die sprechende weiterleitet.
  const site = siteOfSubmission(merged.country);
  const eventUrl = site.own ? `${site.url}${buildEventUrlV2(createdEvent)}` : `${site.url}/events/${createdEvent.id}`;

  await notifySubmitter(submission.email, {
    subject: `Dein Event "${submission.title}" ist online`,
    html: `
      <p>Hallo ${escapeHtml(submission.contact_name)},</p>
      <p>dein Event <strong>${escapeHtml(submission.title)}</strong> ist ab sofort
      auf ${escapeHtml(site.brand)} zu finden:</p>
      <p><a href="${escapeHtml(eventUrl)}">${escapeHtml(eventUrl)}</a></p>
      ${note ? `<p><strong>Anmerkung:</strong> ${escapeHtml(note)}</p>` : ''}
      <p>Viele Grüße<br>${escapeHtml(site.brand)}</p>
    `,
  });

  return NextResponse.json({
    ok: true,
    status: 'approved',
    eventId: createdEvent.id,
    eventUrl,
    geocodedFrom,
    // Nur bei `force` moeglich: der Admin weiss dann, dass das Event
    // veroeffentlicht, aber nicht auffindbar ist.
    withoutCoordinates: latitude === null,
  });
}

/** Benachrichtigung an den Inserenten. Ein Fehler hier darf die bereits
 *  vollzogene Freigabe/Ablehnung nicht umstossen. */
async function notifySubmitter(
  to: string,
  message: { subject: string; html: string },
): Promise<void> {
  try {
    // sendGenericEmail wirft nicht: ohne diese Prüfung stünde ein
    // gescheiterter Versand in keinem Log.
    const result = await sendGenericEmail(to, message.subject, message.html);
    if (!result.success) {
      console.error('[admin/event-submissions] notification email failed:', result.error);
    }
  } catch (err) {
    console.error('[admin/event-submissions] notification email failed:', err);
  }
}
