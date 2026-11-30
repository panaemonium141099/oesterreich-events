/**
 * DELETE /api/app/v1/me/devices/{token} — Gerät abmelden (beim Abmelden in
 * der App). Das Token in der URL kodieren (`encodeURIComponent`).
 */
import { NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'private, no-store' };

export async function DELETE(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Bitte melde dich an.' }, { status: 401, headers: NO_STORE });
  const { error } = await supabase
    .from('push_devices')
    .delete()
    .eq('user_id', user.id)
    .eq('token', decodeURIComponent(token));
  if (error) {
    console.error('[app-api] me/devices DELETE:', error.message);
    return NextResponse.json({ error: 'Abmelden ist fehlgeschlagen.' }, { status: 503, headers: NO_STORE });
  }
  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}
