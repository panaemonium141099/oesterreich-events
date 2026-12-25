'use client';

import { useState, useEffect } from 'react';
import {
  requestGeolocation,
  getStoredLocation,
  storeLocation,
  hasAskedLocation,
  markLocationAsked,
} from '@/lib/geolocation';

interface LocationBannerProps {
  onLocationFound: (lat: number, lng: number) => void;
  /** If true, suppress the auto-fly on mount (e.g. user arrived via URL with explicit context) */
  suppressAutoFly?: boolean;
}

export function LocationBanner({ onLocationFound, suppressAutoFly = false }: LocationBannerProps) {
  const [visible, setVisible] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    const stored = getStoredLocation();
    if (stored) {
      // Only auto-fly to stored location when the user didn't arrive with explicit URL context
      if (!suppressAutoFly) {
        onLocationFound(stored.lat, stored.lng);
      }
      return;
    }
    if (hasAskedLocation()) return;
    const timer = setTimeout(() => setVisible(true), 2500);
    return () => clearTimeout(timer);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const dismiss = () => {
    setClosing(true);
    setTimeout(() => setVisible(false), 180);
  };

  const handleAllow = async () => {
    setRequesting(true);
    markLocationAsked();
    const position = await requestGeolocation();
    if (position) {
      const { latitude, longitude } = position.coords;
      storeLocation(latitude, longitude);
      onLocationFound(latitude, longitude);
    }
    dismiss();
  };

  const handleDismiss = () => {
    markLocationAsked();
    dismiss();
  };

  if (!visible) return null;

  return (
    <div
      className={`absolute bottom-24 left-1/2 z-[30] w-max max-w-[calc(100vw-24px)] -translate-x-1/2 md:bottom-12 location-banner ${
        closing ? 'location-banner-exit' : 'location-banner-enter'
      }`}
    >
      <div className="flex items-center gap-2 rounded-[14px] bg-white py-2 pl-4 pr-2 text-[#0a0a0c] shadow-[0_3px_16px_rgba(0,0,0,0.3)]">
        <p className="m-0 mr-2 text-[15px] font-semibold leading-snug">Events in deiner Nähe zeigen?</p>
        <button type="button" onClick={handleDismiss} className="press-haptic h-11 shrink-0 rounded-[9px] px-3 text-[15px] font-semibold text-[#5a5a60] hover:bg-black/5">
          Später
        </button>
        <button type="button" onClick={handleAllow} disabled={requesting} className="press-haptic h-11 shrink-0 rounded-[9px] bg-[var(--v4-brand)] px-4 text-[15px] font-bold text-[#0a0a0c] hover:bg-[var(--v4-brand-soft)] disabled:opacity-60">
          Erlauben
        </button>
      </div>

      <style jsx>{`
        .location-banner-enter {
          animation: locSlideDown 280ms cubic-bezier(0.34, 1.56, 0.64, 1) forwards;
        }
        .location-banner-exit {
          animation: locFadeOut 180ms ease-in forwards;
        }
        /* Nur die Y-Achse animieren: die horizontale Zentrierung kommt aus
           Tailwinds -translate-x-1/2, das in v4 die eigene CSS-Eigenschaft
           translate setzt. Ein translate(-50%) im Keyframe-transform
           addierte sich dazu, der Banner hing mobil zur Hälfte links aus
           dem Bild (Mobile-Audit 2026-10-22). */
        @keyframes locSlideDown {
          from { opacity: 0; transform: translateY(-12px); }
          to { opacity: 1; transform: translateY(0); }
        }
        @keyframes locFadeOut {
          from { opacity: 1; transform: translateY(0); }
          to { opacity: 0; transform: translateY(-8px); }
        }
        @media (prefers-reduced-motion: reduce) {
          .location-banner-enter,
          .location-banner-exit {
            animation: none !important;
            transform: none;
          }
          .location-banner-enter {
            opacity: 1;
          }
          .location-banner-exit {
            opacity: 0;
          }
        }
      `}</style>
    </div>
  );
}
