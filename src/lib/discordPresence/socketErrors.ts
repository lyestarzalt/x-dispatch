import type { EventEmitter } from 'node:events';

function isEmitter(value: unknown): value is EventEmitter {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as EventEmitter).on === 'function' &&
    typeof (value as EventEmitter).listenerCount === 'function'
  );
}

/**
 * Listens for errors on the socket a transport holds. The Discord package listens only
 * while it connects, so a write to a Discord that has just quit (`write EPIPE` from its
 * heartbeat, Sentry X-DISPATCH-BT) was an uncaught exception in the main process. The
 * socket closes after the error and the package reports that as a disconnection, so the
 * listener has nothing to do but exist.
 */
export function absorbSocketErrors(transport: unknown, onError: (error: unknown) => void): void {
  const socket = (transport as { socket?: unknown } | null)?.socket;
  if (!isEmitter(socket) || socket.listenerCount('error') > 0) return;
  socket.on('error', onError);
}
