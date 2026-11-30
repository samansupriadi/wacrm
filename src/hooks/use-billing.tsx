'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

import type { Plan, Subscription, Usage } from '@/lib/billing/plans';

export interface BillingInvoice {
  id: string;
  plan_id: string;
  months: number;
  amount_idr: number;
  status: 'pending' | 'paid' | 'failed' | 'expired' | 'canceled';
  order_id: string;
  invoice_number: string | null;
  redirect_url: string | null;
  payment_type: string | null;
  paid_at: string | null;
  created_at: string;
}

export interface BillingOverview {
  subscription: Subscription | null;
  subscribedPlan: Plan | null;
  plan: Plan;
  suspended: boolean;
  usage: Usage;
  plans: Plan[];
  invoices: BillingInvoice[];
  canManageBilling: boolean;
  paymentsEnabled: boolean;
  isPlatformAdmin: boolean;
}

interface BillingContextValue {
  billing: BillingOverview | null;
  loading: boolean;
  refresh: () => Promise<void>;
}

const BillingContext = createContext<BillingContextValue>({
  billing: null,
  loading: true,
  refresh: async () => {},
});

/**
 * Loads /api/billing once per dashboard mount and shares it. Failure is
 * non-fatal (billing === null): the dashboard keeps working and the
 * database still enforces every limit.
 */
export function BillingProvider({ children }: { children: ReactNode }) {
  const [billing, setBilling] = useState<BillingOverview | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch('/api/billing', { cache: 'no-store' });
      if (res.ok) setBilling((await res.json()) as BillingOverview);
    } catch {
      // keep the previous value
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const value = useMemo(
    () => ({ billing, loading, refresh }),
    [billing, loading, refresh]
  );
  return (
    <BillingContext.Provider value={value}>{children}</BillingContext.Provider>
  );
}

export function useBilling(): BillingContextValue {
  return useContext(BillingContext);
}
