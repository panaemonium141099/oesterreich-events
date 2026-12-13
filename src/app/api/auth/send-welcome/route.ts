/**
 * POST /api/auth/send-welcome
 *
 * Sends the welcome email to the currently-authenticated user IF they haven't
 * received it yet (profiles.welcome_email_sent_at IS NULL). Fire-and-forget
 * from the signup completion flow — failures are logged but never returned
 * as a hard error so the signup UX stays smooth.
 *
 * Idempotent — safe to call from anywhere in the auth flow. Die native App
 * ruft sie nach der Bestätigung per Code mit ihrem Bearer-Token auf.
 */
import { NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import { sendGenericEmail } from '@/lib/email';
import { renderWelcomeEmail } from '@/emails/welcome';
import { getSite } from '@/lib/site';
import { hasFeature } from '@/lib/site/features';

export async function POST(request: Request) {
  // Website: Sitzung aus den Cookies. Native App: Authorization: Bearer
  // <Zugangstoken> (createServerSupabaseClient kennt beides).
  const supabase = await createServerSupabaseClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ ok: false, reason: 'not_authenticated' }, { status: 401 });
  }

  // Pull profile to check status + greet them by first name
  // Eigene Zeile über get_my_profile(): email und welcome_email_sent_at darf
  // authenticated aus profiles nicht mehr lesen (Migration 20261121120100).
  const { data: profile, error: profileErr } = await supabase
    .rpc('get_my_profile')
    .select('email, first_name, welcome_email_sent_at')
    .single();

  if (profileErr || !profile) {
    return NextResponse.json({ ok: false, reason: 'profile_missing' }, { status: 404 });
  }

  if (profile.welcome_email_sent_at) {
    return NextResponse.json({ ok: true, status: 'already_sent' });
  }

  if (!profile.email) {
    return NextResponse.json({ ok: false, reason: 'no_email_on_profile' }, { status: 422 });
  }

  // Build & send
  const site = getSite();
  const url = new URL(request.url);
  const baseUrl =
    process.env.NEXT_PUBLIC_SITE_URL ||
    `${url.protocol}//${url.host}`;
  const displayName = (profile.first_name || profile.email.split('@')[0] || 'there').trim();

  const html = renderWelcomeEmail({
    displayName,
    mapUrl: `${baseUrl}/map`,
    preferencesUrl: `${baseUrl}/settings/notifications`,
    unsubscribeUrl: `${baseUrl}/api/notifications/unsubscribe?user=${user.id}`,
    // lasstreffen.at behält den bisherigen Wortlaut (ohne `site`).
    site: site.country === 'AT' ? undefined : {
      countryName: site.countryName.de,
      domain: site.domain,
      social: hasFeature('social'),
      spotify: site.spotifyConnect && site.spotifyPublic,
    },
  });

  const result = await sendGenericEmail(
    profile.email,
    'Willkommen bei LassTreffen!',
    html,
  );

  if (!result.success) {
    console.error('[send-welcome]', profile.email, result.error);
    // Don't bubble error to the client — sign-up UX shouldn't break on email
    // service blip. The next blast script run will pick this user up because
    // welcome_email_sent_at stays NULL.
    return NextResponse.json({ ok: false, reason: 'send_failed', error: result.error }, { status: 502 });
  }

  // Stamp idempotency marker
  await supabase
    .from('profiles')
    .update({ welcome_email_sent_at: new Date().toISOString() })
    .eq('id', user.id);

  return NextResponse.json({ ok: true, status: 'sent', messageId: result.id });
}
