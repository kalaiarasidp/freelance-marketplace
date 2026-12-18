import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient, unwrapApiResponse } from '../../api/client';
import type { components } from '../../api/schema';
import { useAuth } from '../../context/AuthContext';

export type DueMilestone = components['schemas']['DueMilestone'];
export type Deposit = components['schemas']['DemoDeposit'];

export function usePayments() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['payments', user?._id],
    enabled: Boolean(user && user.role !== 'admin'),
    queryFn: async () => unwrapApiResponse(await apiClient.GET('/payments/mine')).data,
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchInterval: 30000,
  });
}

export function useRefreshPayments() {
  const cache = useQueryClient();
  return () => Promise.all([
    cache.invalidateQueries({ queryKey: ['payments'] }),
    cache.invalidateQueries({ queryKey: ['contract-payments'] }),
    cache.invalidateQueries({ queryKey: ['wallet-balance'] }),
  ]);
}
