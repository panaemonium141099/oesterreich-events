import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { V4FreeBox } from '@/components/Events/v4/V4FreeBox';

describe('V4FreeBox', () => {
  it('zeigt „Eintritt frei“ und den Weg zum Plan', () => {
    render(<V4FreeBox eventId="test-id"/>);
    expect(document.querySelector('[data-kind="free"]')).toHaveTextContent('Eintritt frei');
    expect(screen.getByRole('link', { name: /abend planen/i })).toBeInTheDocument();
  });

  it('plan-CTA points to /saved (Phase-3 stub for Plan Wizard route)', () => {
    render(<V4FreeBox eventId="test-id"/>);
    expect(screen.getByRole('link', { name: /abend planen/i }).getAttribute('href')).toBe('/saved');
  });

  it('does NOT render ticket trust-copy', () => {
    render(<V4FreeBox eventId="test-id"/>);
    expect(screen.queryByText(/kauf und zahlung/i)).toBeNull();
  });
});
