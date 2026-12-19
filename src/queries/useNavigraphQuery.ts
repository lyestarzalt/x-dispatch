import { useCallback, useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { NavigraphStatus, SignInResult, SignInStart } from '@/lib/navigraph/types';
import { trackEvent } from './useAnalytics';

const navigraphKeys = {
  status: ['navigraph', 'status'] as const,
};

const SIGNED_OUT: NavigraphStatus = { signedIn: false, username: null };

/** Main owns the sign-in and pushes every change; the query only mirrors it. */
export function useNavigraphStatus(): NavigraphStatus {
  const queryClient = useQueryClient();
  useEffect(
    () =>
      window.navigraphAPI.onStatus((status) => {
        queryClient.setQueryData<NavigraphStatus>(navigraphKeys.status, status);
      }),
    [queryClient]
  );
  const { data } = useQuery<NavigraphStatus>({
    queryKey: navigraphKeys.status,
    queryFn: () => window.navigraphAPI.getStatus(),
    // The sign-in belongs to the PC; a tablet is never signed in.
    enabled: window.appAPI?.isRemoteClient !== true,
    staleTime: Infinity,
    gcTime: Infinity,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  return data ?? SIGNED_OUT;
}

export function useNavigraphSignOut() {
  return useMutation({ mutationFn: () => window.navigraphAPI.signOut() });
}

type Codes = Extract<SignInStart, { success: true }>;

/** Where a sign-in stands, for the view that shows it. */
export type SignInPhase =
  | { phase: 'idle' }
  | { phase: 'starting' }
  /** The codes are on screen and the app is waiting for the pilot's approval. */
  | { phase: 'waiting'; codes: Codes }
  | { phase: 'signed_in' }
  | { phase: 'denied' }
  | { phase: 'expired' }
  | { phase: 'error' };

/**
 * One sign-in by the device flow. `begin` is called from a click, never on its own: it asks
 * for the codes and then waits for the approval. `cancel` stops the waiting, and must run
 * when the pilot leaves the sign-in view.
 */
export function useNavigraphSignIn() {
  const [state, setState] = useState<SignInPhase>({ phase: 'idle' });
  // A sign-in that was cancelled or restarted must not write its late answer.
  const run = useRef(0);
  // A sign-in is under way, so leaving the view now is a cancelled one.
  const active = useRef(false);

  const begin = useCallback(async () => {
    const id = ++run.current;
    active.current = true;
    setState({ phase: 'starting' });
    let start: SignInStart;
    try {
      start = await window.navigraphAPI.startSignIn();
    } catch {
      start = { success: false };
    }
    if (run.current !== id) return;
    if (!start.success) {
      active.current = false;
      trackEvent('navigraph_sign_in', { result: 'error' });
      setState({ phase: 'error' });
      return;
    }
    setState({ phase: 'waiting', codes: start });
    let result: SignInResult;
    try {
      result = await window.navigraphAPI.completeSignIn();
    } catch {
      result = 'error';
    }
    if (run.current !== id || result === 'cancelled') return;
    active.current = false;
    trackEvent('navigraph_sign_in', { result });
    setState({ phase: result });
  }, []);

  const cancel = useCallback(() => {
    run.current++;
    if (active.current) trackEvent('navigraph_sign_in', { result: 'cancelled' });
    active.current = false;
    setState({ phase: 'idle' });
    void window.navigraphAPI.cancelSignIn();
  }, []);

  return { state, begin, cancel };
}
