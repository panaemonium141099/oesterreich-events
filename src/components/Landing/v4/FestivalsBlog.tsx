/**
 * „Festivals" und „Aus dem Blog" nebeneinander (fn-30.6, Mockup D `.duo`):
 * zwei Listen mit 92×64-Bild, Titel und zwei Zeilen Kleingedrucktem.
 * Festivals: Zeitraum · Ort, darunter bis zu drei Acts; Blog: Kategorie ·
 * Datum. Unter 768 px stehen die Listen untereinander. Server-Komponente.
 *
 * Festival-Bilder kommen von beliebigen Veranstalter-Websites, deshalb ein
 * einfaches <img> statt next/image (keine Host-Freigabe nötig); Blog-Bilder
 * liegen im Projekt und gehen über next/image.
 */

import Image from 'next/image';
import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import type { LandingFestival } from '@/lib/v4/get-landing-data';
import type { LandingPost } from '@/lib/v4/landing-picks';
import { dayRangeLabel, shortDateWithYear } from '@/lib/landing/day-labels';

/** Der erste Eintrag jeder Spalte steht groß, die übrigen als Zeilen. */
const row = (lead: boolean) => lead
  ? 'press-haptic mb-6 block'
  : 'press-haptic grid grid-cols-[104px_minmax(0,1fr)] items-center gap-4 py-2.5 xl:grid-cols-[136px_minmax(0,1fr)] xl:gap-6';
const img = (lead: boolean) => lead
  ? 'mb-4 aspect-[16/9] w-full rounded-[14px] bg-[var(--v4-surface-elevated)] object-cover'
  : 'h-[72px] w-[104px] xl:h-[92px] xl:w-[136px] rounded-[10px] bg-[var(--v4-surface-elevated)] object-cover';
const name = (lead: boolean) => lead
  ? 'block text-[21px] xl:text-[26px] font-bold leading-[1.2] tracking-[-0.02em] text-[var(--v4-ink)]'
  : 'line-clamp-2 text-[16px] xl:text-[18px] font-semibold leading-[1.25] text-[var(--v4-ink)]';

function Head({ title, href, all, testId }: { title: string; href: string; all: string; testId: string }) {
  return (
    <div className="mb-5 flex items-baseline md:mb-6 gap-3">
      <h2 className="m-0 text-[25px] font-bold tracking-[-0.03em] md:text-[32px] xl:text-[36px] text-[var(--v4-ink)]">{title}</h2>
      <Link href={href} className="press-haptic ml-auto whitespace-nowrap text-[15px] font-semibold text-[var(--v4-brand-soft)] hover:text-white" data-testid={testId}>
        {all}
      </Link>
    </div>
  );
}

export function FestivalsBlog({ festivals, posts }: { festivals: LandingFestival[]; posts: LandingPost[] }) {
  const t = useTranslations('Landing.FestivalsBlog');
  const tShelves = useTranslations('Landing.Shelves');
  const locale = useLocale();
  if (festivals.length === 0 && posts.length === 0) return null;
  const join = (from: string, to: string) => tShelves('range', { from, to });

  return (
    <section className="mt-20 grid gap-x-14 gap-y-16 md:mt-28 md:grid-cols-2 xl:mt-36 xl:gap-x-24 [&>*]:min-w-0" data-testid="festivals-blog">
      {festivals.length > 0 && (
        <div data-testid="festivals-column">
          <Head title={t('festivals')} href="/festivals" all={t('allFestivals')} testId="festivals-all"/>
          {festivals.map((f, i) => {
            const when = dayRangeLabel(f.starts_at, f.ends_at, locale, join);
            const meta = [when, f.city].filter(Boolean).join(' · ');
            return (
              <Link key={f.id} href={`/festivals/${f.slug}`} className={row(i === 0)} data-track="landing_festival_click" data-track-id={f.id}>
                {/* eslint-disable-next-line @next/next/no-img-element -- Veranstalter-Bild von beliebigem Host */}
                <img src={f.image_url ?? '/images/categories/musik-1.jpg'} alt="" loading="lazy" width={516} height={290} className={img(i === 0)}/>
                <span className="block min-w-0">
                  <b className={name(i === 0)}>{f.canonical_name}</b>
                  {meta && <small className="mt-0.5 block text-[14px] text-[var(--v4-ink-70)]">{meta}</small>}
                  {f.acts.length > 0 && (
                    <small className="mt-0.5 block truncate text-[14px] text-[var(--v4-ink-70)]">{f.acts.join(', ')}</small>
                  )}
                </span>
              </Link>
            );
          })}
        </div>
      )}
      {posts.length > 0 && (
        <div data-testid="blog-column">
          <Head title={t('blog')} href="/blog" all={t('allPosts')} testId="blog-all"/>
          {posts.map((p, i) => (
            <Link key={p.slug} href={`/blog/${p.slug}`} className={row(i === 0)} data-track="landing_post_click" data-track-id={p.slug}>
              <Image src={p.image} alt="" width={516} height={290} sizes={i === 0 ? '(max-width: 767px) 100vw, 44vw' : '136px'} className={img(i === 0)}/>
              <span className="block min-w-0">
                <b className={name(i === 0)}>{p.title}</b>
                <small className="mt-0.5 block text-[14px] text-[var(--v4-ink-70)]">
                  {[p.category, shortDateWithYear(p.publishDate, locale)].filter(Boolean).join(' · ')}
                </small>
              </span>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}
