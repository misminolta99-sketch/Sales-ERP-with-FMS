// Data hooks for the sales pages (transactions, dashboard, warehouse, reports).
import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api';

const BASE = (import.meta.env.VITE_API_URL || '/api').replace(/\/$/, '');

/** {a: 1, b: ''} → "a=1" (empty values left out). */
export function qs(params) {
  return new URLSearchParams(
    Object.entries(params).filter(([, v]) => v !== '' && v != null)
  ).toString();
}

/** Link that downloads an export (the browser sends the login cookie itself). */
export const exportUrl = (path, params) => `${BASE}${path}?${qs(params)}`;

/** Waits until typing pauses (e.g. search boxes) before using the value. */
export function useDebounced(value, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

const keep = (prev) => prev; // keep showing old data while new filters load

export function useTransactions(params) {
  const q = qs(params);
  return useQuery({
    queryKey: ['tx', 'list', q],
    queryFn: () => api.get(`/transactions?${q}`),
    placeholderData: keep,
  });
}

export function useTxOptions() {
  return useQuery({
    queryKey: ['tx', 'options'],
    queryFn: () => api.get('/transactions/options'),
    staleTime: 5 * 60_000,
  });
}

export function useDashboard(params) {
  const q = qs(params);
  return useQuery({
    queryKey: ['tx', 'dashboard', q],
    queryFn: () => api.get(`/dashboard?${q}`),
    placeholderData: keep,
  });
}

export function useWarehouse(params) {
  const q = qs(params);
  return useQuery({
    queryKey: ['tx', 'warehouse', q],
    queryFn: () => api.get(`/warehouse?${q}`),
    placeholderData: keep,
  });
}

export function useReport(type, params) {
  const q = qs(params);
  return useQuery({
    queryKey: ['tx', 'report', type, q],
    queryFn: () => api.get(`/reports/${type}?${q}`),
    placeholderData: keep,
  });
}

/** Add / edit / delete / undo / bulk. Every change refreshes all sales pages. */
export function useTxActions() {
  const qc = useQueryClient();
  const onSuccess = () => qc.invalidateQueries({ queryKey: ['tx'] });
  const create = useMutation({
    mutationFn: (row) => api.post('/transactions', row).then((r) => r.row),
    onSuccess,
  });
  const update = useMutation({
    mutationFn: ({ id, ...row }) => api.patch(`/transactions/${id}`, row).then((r) => r.row),
    onSuccess,
  });
  const remove = useMutation({
    mutationFn: (id) => api.del(`/transactions/${id}`).then((r) => r.rows),
    onSuccess,
  });
  const bulkDelete = useMutation({
    mutationFn: (ids) => api.post('/transactions/bulk-delete', { ids }).then((r) => r.rows),
    onSuccess,
  });
  const restore = useMutation({
    mutationFn: (rows) => api.post('/transactions/restore', { rows }),
    onSuccess,
  });
  const bulkUpdate = useMutation({
    mutationFn: (body) => api.post('/transactions/bulk-update', body),
    onSuccess,
  });
  return { create, update, remove, bulkDelete, restore, bulkUpdate };
}
