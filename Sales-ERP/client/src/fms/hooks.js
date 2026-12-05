// Data hooks for the FMS pages (TanStack Query).
import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { useToast } from '../components/Toast';

export const FMS_REFRESH_MS = 60_000; // FMS pages re-load from the server every 60 s

/** Step configuration from the server (rarely changes, so cached for the session). */
export function useFmsConfig() {
  return useQuery({
    queryKey: ['fms', 'config'],
    queryFn: () => api.get('/fms/config'),
    staleTime: Infinity,
  });
}

/** Party / item names for the New Enquiry form. */
export function useSuggestions(enabled) {
  return useQuery({
    queryKey: ['fms', 'suggestions'],
    queryFn: () => api.get('/fms/suggestions'),
    enabled,
    staleTime: 5 * 60_000,
  });
}

/** Active orders + KPI summary. Refreshes every minute. */
export function useActiveOrders() {
  return useQuery({
    queryKey: ['fms', 'orders', 'active'],
    queryFn: () => api.get('/fms/orders?status=active'),
    refetchInterval: FMS_REFRESH_MS,
  });
}

/** One order (used by the drawer, also for orders that are completed / lost). */
export function useOrder(id, initial) {
  return useQuery({
    queryKey: ['fms', 'order', id],
    queryFn: () => api.get(`/fms/orders/${id}`).then((r) => r.order),
    enabled: !!id,
    initialData: initial,
    refetchInterval: FMS_REFRESH_MS,
  });
}

/**
 * The current time, updated every minute — so "Late by 5h" / "Due soon"
 * labels tick over on their own without reloading the page.
 */
export function useNow(intervalMs = 60_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

/**
 * Done / Won / Lost / New enquiry. After each action the screen updates at
 * once with the order the server sends back, then the list refreshes.
 */
export function useOrderActions() {
  const qc = useQueryClient();
  const toast = useToast();

  const apply = (order) => {
    qc.setQueryData(['fms', 'order', order.id], order);
    qc.setQueryData(['fms', 'orders', 'active'], (old) => {
      if (!old) return old;
      const rest = old.orders.filter((o) => o.id !== order.id);
      return { ...old, orders: order.status === 'ACTIVE' ? [order, ...rest] : rest };
    });
    qc.invalidateQueries({ queryKey: ['fms', 'orders'] }); // refresh KPIs in the background
  };

  const onError = (err) => {
    toast.error(err.message);
    if (err.status === 409) qc.invalidateQueries({ queryKey: ['fms'] }); // someone else moved it — reload
  };

  const create = useMutation({
    mutationFn: (data) => api.post('/fms/orders', data).then((r) => r.order),
    onSuccess: (o) => {
      apply(o);
      qc.invalidateQueries({ queryKey: ['fms', 'suggestions'] });
      toast.success(`Enquiry ${o.code} logged`);
    },
  });

  const done = useMutation({
    mutationFn: ({ order, invoiceNo }) =>
      api
        .post(`/fms/orders/${order.id}/done`, { step: order.currentStep, invoiceNo })
        .then((r) => r.order),
    onSuccess: apply,
    onError,
  });

  const decide = useMutation({
    mutationFn: ({ order, ...body }) =>
      api
        .post(`/fms/orders/${order.id}/decide`, { step: order.currentStep, ...body })
        .then((r) => r.order),
    onSuccess: apply,
    onError,
  });

  return { create, done, decide };
}

// ================================================================ Lost register

export function useLostRegister(params) {
  const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString();
  return useQuery({
    queryKey: ['fms', 'lost', qs],
    queryFn: () => api.get(`/fms/lost${qs ? `?${qs}` : ''}`),
    refetchInterval: FMS_REFRESH_MS,
    placeholderData: (prev) => prev, // keep the old table while a new filter loads
  });
}

// =================================================================== Complaints

export function useComplaints(status = 'open') {
  return useQuery({
    queryKey: ['fms', 'complaints', status],
    queryFn: () => api.get(`/fms/complaints?status=${status}`),
    refetchInterval: FMS_REFRESH_MS,
    placeholderData: (prev) => prev,
  });
}

export function useComplaint(id, initial) {
  return useQuery({
    queryKey: ['fms', 'complaint', id],
    queryFn: () => api.get(`/fms/complaints/${id}`).then((r) => r.complaint),
    enabled: !!id,
    initialData: initial,
    refetchInterval: FMS_REFRESH_MS,
  });
}

/** Done (Admin/Sales) and the MD decision Critical / Normal (Admin only). */
export function useComplaintActions() {
  const qc = useQueryClient();
  const toast = useToast();

  const apply = (c) => {
    qc.setQueryData(['fms', 'complaint', c.id], c);
    qc.invalidateQueries({ queryKey: ['fms', 'complaints'] });
  };
  const onError = (err) => {
    toast.error(err.message);
    if (err.status === 409) qc.invalidateQueries({ queryKey: ['fms'] });
  };

  const done = useMutation({
    mutationFn: (c) =>
      api.post(`/fms/complaints/${c.id}/done`, { step: c.currentStep }).then((r) => r.complaint),
    onSuccess: apply,
    onError,
  });
  const decide = useMutation({
    mutationFn: ({ complaint, decision }) =>
      api
        .post(`/fms/complaints/${complaint.id}/decide`, { step: complaint.currentStep, decision })
        .then((r) => r.complaint),
    onSuccess: apply,
    onError,
  });
  return { done, decide };
}
