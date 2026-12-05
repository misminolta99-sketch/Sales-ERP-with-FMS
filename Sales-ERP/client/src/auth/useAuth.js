// Who is logged in? Uses TanStack Query to call GET /api/auth/me once and cache it.
//
//   const { user, isLoading, login, logout } = useAuth();
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';

export const ME_KEY = ['auth', 'me'];

export function useAuth() {
  const qc = useQueryClient();

  const me = useQuery({
    queryKey: ME_KEY,
    queryFn: async () => {
      try {
        const { user } = await api.get('/auth/me');
        return user;
      } catch (err) {
        if (err.status === 401) return null; // simply not logged in
        throw err;
      }
    },
    staleTime: 5 * 60 * 1000,
    retry: false,
  });

  const login = useMutation({
    mutationFn: (creds) => api.post('/auth/login', creds),
    onSuccess: ({ user }) => qc.setQueryData(ME_KEY, user),
  });

  const logout = useMutation({
    mutationFn: () => api.post('/auth/logout'),
    onSettled: () => {
      qc.clear(); // forget every cached page of data
      qc.setQueryData(ME_KEY, null);
    },
  });

  return { user: me.data ?? null, isLoading: me.isLoading, error: me.error, login, logout };
}
