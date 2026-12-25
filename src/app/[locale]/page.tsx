/**
 * Startseite als Tagesausgabe (fn-30), statische Shell (§10.2).
 *
 * WIRKLICH fully static/ISR: kein cookies(), kein auth, keine
 * personalisierten Queries im RSC-Pfad. getLandingData() nutzt einen
 * cookie-freien Anon-Client → dieselbe gecachte HTML für ALLE Besucher.
 *
 * Gestaltung nach Entwurf A „Silhouette" (2026-12, mit dem Taste-Skill,
 * docs/design/landing-silhouette/): Bühne in Markenfarbe mit Slogan und
 * Wahrzeichen (Masthead), darunter ohne Kästen Tipp des Tages und Saison,
 * Heute Abend als Programmheft, Wochenende, Karte als Band, Diese Woche live,
 * Dorffeste, alle Regionen, Festivals + Blog, Freizeit und als Schlussband
 * Newsletter und Veranstalter. Inhalte und Auswahl stammen unverändert aus
 * der Tagesausgabe (fn-30, `landing-picks.ts`).
 *
 * Client-Inseln: DateLine (Wetter, Mitternacht), DayLinks (Tage nach
 * Mitternacht), SeasonWeather, ArtistsLive (einziger Leser von
 * /api/me/landing, nur mit sb-Cookie), ProgramListIsland (abgelaufene Zeilen
 * ausblenden), ActivitiesShelf (Titel nach Wetter), NewsletterRow (Formular).
 */

import {
  Masthead,
  TipOfDay,
  SeasonCard,
  MapTile,
  ArtistsLive,
  ProgramList,
  WeekendShelf,
  DorffesteShelf,
  RegionShelf,
  FestivalsBlog,
  ActivitiesShelf,
  NewsletterRow,
  OrganizerRow,
  DevNotice,
} from '@/components/Landing/v4';
import type { Metadata } from 'next';
import { hasLocale } from 'next-intl';
import { setRequestLocale } from 'next-intl/server';
import { bilingualAlternates } from '@/lib/seo/canonical';
import { AuthErrorToast } from '@/components/Landing/AuthErrorToast';
import { Footer } from '@/components/Legal/Footer';
import { getLandingData } from '@/lib/v4/get-landing-data';
import { LANDING_SECTION } from '@/components/Landing/v4/LandingShelves';
import { routing } from '@/i18n/routing';
import { hasFeature } from '@/lib/site/features';

export const revalidate = 3600;

/** Abstand zwischen den Abschnitten. */
const SECTION = LANDING_SECTION;

/**
 * Canonical + hreflang der Startseite. Lag bis 2026-09 im Layout und galt
 * damit versehentlich für alle Unterseiten (siehe Kommentar dort). Die
 * Startseite ist der einzige Ort, an dem der alte Layout-Wert korrekt
 * war: sie existiert wirklich zweisprachig, also kanonisiert /en auf
 * sich selbst.
 */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  return { alternates: bilingualAlternates('', locale) };
}

export default async function LandingPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  // fn-17: setRequestLocale MUSS vor jeder Übersetzung stehen, sonst kippt
  // next-intl die Route in dynamisches Rendering und die ISR-Shell ist weg.
  const { locale: rawLocale } = await params;
  const locale = hasLocale(routing.locales, rawLocale)
    ? rawLocale
    : routing.defaultLocale;
  setRequestLocale(locale);
  const data = await getLandingData();

  return (
    <div className="min-h-screen text-[var(--v4-ink)] bg-[var(--v4-surface)] flex flex-col">
      <AuthErrorToast/>

      <main className="flex-1">
        <Masthead today={data.today} countryTotal={data.countryTotal}/>

        <div className="lt-wide">
          <section
            className="mt-12 grid grid-cols-1 gap-x-14 gap-y-16 md:mt-20 lg:grid-cols-[1.55fr_1fr] xl:gap-x-20 2xl:gap-x-28 [&>*]:min-w-0"
            data-testid="landing-stage"
          >
            {data.tip && <TipOfDay tip={data.tip}/>}
            <SeasonCard season={data.season} className={data.tip ? '' : 'lg:col-span-2'}/>
          </section>

          <ProgramList events={data.program} today={data.today} className={SECTION}/>
          <WeekendShelf events={data.weekend} range={data.weekendRange}/>
          <MapTile pins={data.mapPins} className={SECTION}/>
          {data.artistsLive.length > 0 && <ArtistsLive artists={data.artistsLive} className={SECTION}/>}
          <DorffesteShelf events={data.dorffeste}/>
          <RegionShelf/>
          {(hasFeature('blog') || hasFeature('festivals')) && <FestivalsBlog festivals={data.festivals} posts={data.posts}/>}
          {hasFeature('activities') && <ActivitiesShelf activities={data.activities}/>}
        </div>

        {(hasFeature('newsletter') || hasFeature('inserat')) && (
          <div className="mt-20 bg-[var(--v4-brand)] py-14 md:mt-32 md:py-20 xl:mt-40" data-testid="closing-band">
            <div className="lt-wide grid gap-x-16 gap-y-14 lg:grid-cols-[1.35fr_1fr] xl:gap-x-28 [&>*]:min-w-0">
              {hasFeature('newsletter') && <NewsletterRow/>}
              {hasFeature('inserat') && <OrganizerRow/>}
            </div>
          </div>
        )}
      </main>

      <Footer notice={<DevNotice/>}/>
    </div>
  );
}
