import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { V4TicketBox } from '@/components/Events/v4/V4TicketBox';

describe('V4TicketBox', () => {
  it('nennt den Ticketshop im Knopf, dazu den Preis', () => {
    render(<V4TicketBox eventId="test-id" provider="Eventim" priceFrom="€ 48,00" ticketUrl="https://eventim.de/x"/>);
    expect(screen.getByText('€ 48,00')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /tickets bei eventim/i })).toBeInTheDocument();
  });

  it('kürzt den Knopf, wenn der Name des Ticketshops nicht hineinpasst', () => {
    render(<V4TicketBox eventId="test-id" provider="Theaterkassa der Stadt Baden" priceFrom="€ 48,00" ticketUrl="x"/>);
    expect(screen.getByRole('link', { name: /tickets sichern/i })).toBeInTheDocument();
  });

  it('CTA href is the ticketUrl', () => {
    render(<V4TicketBox eventId="test-id" provider="oeticket" priceFrom="€ 25,00" ticketUrl="https://oeticket.com/abc"/>);
    expect(screen.getByRole('link', { name: /tickets bei oeticket/i }).getAttribute('href')).toBe('https://oeticket.com/abc');
  });

  it('trägt ohne Anlass kein Etikett', () => {
    render(<V4TicketBox eventId="test-id" provider="Eventim" priceFrom="€ 10" ticketUrl="x"/>);
    expect(document.querySelector('[data-v4-badge]')).toBeNull();
  });

  it('variant="match" swaps to gold match badge with personalized label', () => {
    render(<V4TicketBox eventId="test-id" provider="Eventim" priceFrom="€ 10" ticketUrl="x" variant="match" artistName="Bilderbuch"/>);
    expect(document.querySelector('[data-v4-badge][data-kind="match"]')).toBeTruthy();
    expect(screen.getByText(/du folgst bilderbuch/i)).toBeInTheDocument();
  });

  it('variant="lineup" shows lineup badge with artist-in-lineup wording', () => {
    render(<V4TicketBox eventId="test-id" provider="Eventim" priceFrom="€ 10" ticketUrl="x" variant="lineup" artistName="Wanda"/>);
    expect(document.querySelector('[data-v4-badge][data-kind="lineup"]')).toBeTruthy();
    expect(screen.getByText(/wanda im line-up/i)).toBeInTheDocument();
  });

  it('sagt, dass der Kauf beim Ticketshop passiert', () => {
    render(<V4TicketBox eventId="test-id" provider="Eventim" priceFrom="€ 10" ticketUrl="x"/>);
    expect(screen.getByText('Kauf und Zahlung laufen über den offiziellen Ticketshop von Eventim.')).toBeInTheDocument();
  });

  it('ticket-shop link opens in new tab + rel safe', () => {
    render(<V4TicketBox eventId="test-id" provider="Eventim" priceFrom="€ 10" ticketUrl="x"/>);
    const link = screen.getByRole('link', { name: /tickets bei eventim/i });
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toMatch(/noopener/);
    expect(link.getAttribute('rel')).toMatch(/noreferrer/);
  });

  it('ticket click is tracked with event id and provider (Affiliate-Auswertung)', () => {
    render(<V4TicketBox eventId="test-id" provider="Eventim" priceFrom="€ 10" ticketUrl="x"/>);
    const link = screen.getByRole('link', { name: /tickets bei eventim/i });
    expect(link.getAttribute('data-track')).toBe('ticket_click');
    expect(link.getAttribute('data-track-id')).toBe('test-id');
    expect(link.getAttribute('data-track-provider')).toBe('Eventim');
  });
});
