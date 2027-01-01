import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AssistantAccessStatus } from '@/lib/assistant/types';

export const assistantAccessKey = ['assistantAccess', 'status'] as const;

export function useAssistantAccessStatus(enabled = true) {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!enabled) return;
    return window.assistantAPI.onStatusChanged((status) => {
      queryClient.setQueryData(assistantAccessKey, status);
    });
  }, [enabled, queryClient]);
  return useQuery({
    queryKey: assistantAccessKey,
    queryFn: () => window.assistantAPI.getStatus(),
    enabled,
    staleTime: 10_000,
    // An assistant that goes quiet sends nothing, so the list is re-read to let it drop off.
    refetchInterval: 30_000,
  });
}

function useStatusMutation<A>(fn: (arg: A) => Promise<AssistantAccessStatus>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (status) => queryClient.setQueryData(assistantAccessKey, status),
  });
}

export const useSetAssistantEnabled = () =>
  useStatusMutation((enabled: boolean) => window.assistantAPI.setEnabled(enabled));
export const useResetAssistantToken = () =>
  useStatusMutation(() => window.assistantAPI.resetToken());

/** "Add to <app>": resolves with what became of it; the app itself asks the pilot to confirm. */
export const useConnectAssistantApp = () =>
  useMutation({ mutationFn: (clientId: string) => window.assistantAPI.connectApp(clientId) });

/** Opens the folder of an assistant app's config file; resolves false when it is not there. */
export const useOpenAssistantConfigFolder = () =>
  useMutation({ mutationFn: (clientId: string) => window.assistantAPI.openConfigFolder(clientId) });
