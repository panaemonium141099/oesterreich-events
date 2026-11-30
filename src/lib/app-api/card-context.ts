/**
 * Übersetzer und Ursprung für Event-Karten der App-Routen (Deutsch, Land
 * der Seite). Eine Stelle für die Umkreis-Routen und den Feed.
 */
import { createTranslator } from 'next-intl';
import { loadMessages } from '@/i18n/messages';
import { getSite, SITE_ORIGIN } from '@/lib/site';
import type { AppLandingContext, AppTranslate } from './landing';

export async function appCardContext(): Promise<AppLandingContext> {
  const messages = await loadMessages('de', getSite());
  const t = createTranslator({ locale: 'de', messages }) as unknown as AppTranslate;
  return { t, locale: 'de', origin: SITE_ORIGIN, mapboxToken: null };
}
