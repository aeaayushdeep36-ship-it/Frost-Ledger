// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import App from '../App';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { useAuditStore } from '../store/useAuditStore';

beforeEach(() => {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: query.includes('prefers-reduced-motion'),
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });

  if (!URL.createObjectURL) {
    URL.createObjectURL = vi.fn(() => 'blob:mock-url');
  }
  if (!URL.revokeObjectURL) {
    URL.revokeObjectURL = vi.fn();
  }
});

afterEach(() => {
  cleanup();
});

describe('FrostLedger 2.0 Full-App DOM Integration & Resilience Suite', () => {
  it('renders interactive rainforest hero, hydrates demo fleet, navigates all 4 studio views, logs events, enforces method lock, exports CSV/JSON, and survives empty facility state', async () => {
    await useAuditStore.getState().resetDemoFleet();

    render(<App />);

    // 1. Verify Rainforest Hero & Studio hydration
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'FrostLedger' })).toBeTruthy();
      expect(screen.getByText(/Active Facility · Cascadia Campus & Market Commons/i)).toBeTruthy();
      expect(screen.getByText('Fleet Compliance Queue')).toBeTruthy();
    });

    const studioNav = screen.getByRole('navigation', { name: 'Workbench Views' });

    // 2. Navigate to Inspector view
    fireEvent.click(within(studioNav).getByRole('button', { name: /Inspector/i }));
    await waitFor(() => {
      expect(screen.getByText(/Raindrop Clock · 30-Day Projection/i)).toBeTruthy();
      expect(screen.getByRole('button', { name: /Log Top-Off/i })).toBeTruthy();
    });

    // 3. Open ServiceEventDrawer (Log Top-Off), enter pounds, verify live preview & submit
    fireEvent.click(screen.getByRole('button', { name: /Log Top-Off/i }));
    await waitFor(() => {
      expect(screen.getByText('Log Refrigerant Service Event')).toBeTruthy();
    });

    const lbsInput = screen.getByLabelText(/Refrigerant \(lbs\)/i);
    fireEvent.change(lbsInput, { target: { value: '12.5' } });
    await waitFor(() => {
      expect(screen.getByText(/Live Pre-Save 40 CFR 84.106 Preview/i)).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: /Record Service Event/i }));
    await waitFor(() => {
      expect(screen.queryByText('Log Refrigerant Service Event')).toBeNull();
    });

    // 4. Navigate to Simulator view
    fireEvent.click(within(studioNav).getByRole('button', { name: /Simulator/i }));
    await waitFor(() => {
      expect(screen.getByText(/Carbon River · SNAP Retrofit Simulator/i)).toBeTruthy();
      expect(screen.getByText(/Annual Emissions Diversion/i)).toBeTruthy();
    });

    // 5. Navigate to Ledger view & verify 40 CFR 84.106(b)(3) Method Lock + CSV/JSON Exports
    fireEvent.click(within(studioNav).getByRole('button', { name: /Ledger/i }));
    await waitFor(() => {
      expect(screen.getByText('Facility Auditor Ledger')).toBeTruthy();
      expect(screen.getByRole('button', { name: /EPA PDF Binder/i })).toBeTruthy();
    });

    const reasonInput = screen.getByPlaceholderText(/Documented reason/i);
    fireEvent.change(reasonInput, { target: { value: 'Audit test switch' } });
    fireEvent.click(screen.getByRole('button', { name: /^Switch$/i }));
    await waitFor(() => {
      expect(screen.getByText(/prohibits switching leak calculation methods/i)).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: /Fleet CSV/i }));
    await waitFor(() => {
      expect(screen.getByText(/Downloaded Fleet CSV/i)).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: /^JSON$/i }));
    await waitFor(() => {
      expect(screen.getByText(/Downloaded local JSON workspace backup/i)).toBeTruthy();
    });

    // 6. Click "Start Blank" and verify ALL 4 studio views render cleanly on an empty facility
    fireEvent.click(screen.getByRole('button', { name: /Start Blank/i }));
    await waitFor(() => {
      expect(screen.getByText(/Active Facility · New Facility/i)).toBeTruthy();
    });

    fireEvent.click(within(studioNav).getByRole('button', { name: /Canopy/i }));
    await waitFor(() => {
      expect(screen.getByText('Empty Facility Queue')).toBeTruthy();
    });

    fireEvent.click(within(studioNav).getByRole('button', { name: /Inspector/i }));
    await waitFor(() => {
      expect(screen.getByText('No Appliances Registered')).toBeTruthy();
    });

    fireEvent.click(within(studioNav).getByRole('button', { name: /Simulator/i }));
    await waitFor(() => {
      expect(screen.getByText('No appliance selected')).toBeTruthy();
    });

    fireEvent.click(within(studioNav).getByRole('button', { name: /Ledger/i }));
    await waitFor(() => {
      expect(screen.getByText('No appliances match this filter.')).toBeTruthy();
    });

    // 7. Restore demo fleet via Reset Demo button
    fireEvent.click(screen.getByRole('button', { name: /Reset Demo/i }));
    await waitFor(() => {
      expect(screen.getByText(/Active Facility · Cascadia Campus & Market Commons/i)).toBeTruthy();
    });
  });

  it('ErrorBoundary catches uncaught render crashes and displays FrostLedger Recovery Mode', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    function Bomb(): never {
      throw new Error('Simulated GPU driver fault');
    }

    render(
      <ErrorBoundary>
        <Bomb />
      </ErrorBoundary>,
    );

    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.getByText('FrostLedger Recovery Mode')).toBeTruthy();
    expect(screen.getByText('Simulated GPU driver fault')).toBeTruthy();
    spy.mockRestore();
  });
});
