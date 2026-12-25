'use client';

/**
 * V4SearchInput — controlled search field used on the landing hero AND
 * in the global top-nav. Submitting (Enter or icon-click) navigates to
 *
 *     /entdecken?search=<query>
 *
 * which `useFilteredEvents` consumes as a free-text filter on the list
 * mode. Empty / whitespace-only queries are no-ops so an accidental
 * Enter doesn't strip an existing filter.
 *
 * Two visual variants are baked in: a tall white field ("hero", landing
 * stage; an empty submit focuses the field) and a compact pill ("nav") with an extra ⌘K kbd
 * hint on the right. Everything else is shared.
 *
 * fn-17: Router kommt aus @/i18n/navigation — auf /en-Seiten landet die
 * Suche damit auf /en/entdecken; Placeholder/Labels aus messages/.
 */

import { useState, useEffect, useRef, FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter, usePathname } from '@/i18n/navigation';

interface V4SearchInputProps {
  variant: 'hero' | 'nav';
  placeholder?: string;
  /** Forwarded to the input — useful on the landing hero where typing
   *  should start without an extra click. Always false in the top-nav. */
  autoFocus?: boolean;
  /** Optional override for the destination route. Default '/entdecken'. */
  destination?: string;
  className?: string;
}

export function V4SearchInput({
  variant,
  placeholder,
  autoFocus = false,
  destination = '/entdecken',
  className,
}: V4SearchInputProps) {
  const t = useTranslations('Search');
  const router = useRouter();
  const pathname = usePathname();
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const placeholderText = placeholder ?? t('placeholder');

  // Die Nav-Variante lebt im Root-Layout und bleibt über Seitenwechsel
  // gemountet: der zuletzt gesuchte Begriff stand deshalb auf jeder
  // Folgeseite noch im Feld (2026-10-11). Beim Pfadwechsel den ?search-
  // Wert der neuen Seite übernehmen bzw. leeren. window.location statt
  // useSearchParams, weil das die statischen Seiten in einen CSR-Bailout
  // zwingen würde (gleiches Muster wie V4LocaleSwitcher).
  useEffect(() => {
    if (variant !== 'nav' || typeof window === 'undefined') return;
    setQuery(new URLSearchParams(window.location.search).get('search') ?? '');
  }, [pathname, variant]);

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const q = query.trim();
    if (!q) {
      inputRef.current?.focus();
      return;
    }
    router.push(`${destination}?search=${encodeURIComponent(q)}`);
  }

  if (variant === 'nav') {
    return (
      <form
        onSubmit={onSubmit}
        role="search"
        aria-label={t('ariaLabel')}
        className={
          'hidden lg:inline-flex items-center gap-2 w-[260px] min-w-0 px-3 py-2 rounded-full border border-[var(--v4-hairline-2)] focus-within:border-[var(--v4-hairline-3)] transition-colors ' +
          (className ?? '')
        }
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="text-[var(--v4-ink-50)]">
          <circle cx="11" cy="11" r="8" />
          <path d="m21 21-4.3-4.3" />
        </svg>
        <input
          type="search"
          name="search"
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder={placeholderText}
          className="flex-1 bg-transparent border-0 outline-none text-[16px] md:text-[13px] text-[var(--v4-ink)] placeholder-[var(--v4-ink-50)] min-w-0"
        />
        <kbd className="hidden xl:inline-block px-1.5 py-px text-[10px] rounded border border-[var(--v4-hairline-2)] text-[var(--v4-ink-30)] flex-shrink-0">
          ⌘ K
        </kbd>
      </form>
    );
  }

  // hero variant
  return (
    <form
      onSubmit={onSubmit}
      role="search"
      aria-label={t('ariaLabel')}
      className={
        'flex h-[56px] md:h-[60px] w-full items-center gap-3 rounded-[14px] bg-white pl-[18px] pr-[7px] text-[#0a0a0c] focus-within:ring-[3px] focus-within:ring-[var(--v4-brand-soft)] ' +
        (className ?? '')
      }
    >
      <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="flex-shrink-0">
        <circle cx="11" cy="11" r="8" />
        <path d="m21 21-4.3-4.3" />
      </svg>
      <input
        ref={inputRef}
        type="search"
        name="search"
        value={query}
        onChange={e => setQuery(e.target.value)}
        placeholder={placeholderText}
        autoFocus={autoFocus}
        className="flex-1 bg-transparent border-0 outline-none text-[16px] md:text-[17px] text-[#0a0a0c] placeholder-[#5a5a60] min-w-0"
      />
      <button
        type="submit"
        aria-label={t('submit')}
        className="press-haptic flex-shrink-0 inline-flex items-center justify-center h-[43px] md:h-[46px] px-4 md:px-5 rounded-[9px] bg-[#0a0a0c] text-white text-[15px] font-semibold"
      >
        {t('submit')}
      </button>
    </form>
  );
}
