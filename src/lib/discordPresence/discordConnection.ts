import { Client } from '@xhayper/discord-rpc';
import { errorMessage } from '@/lib/utils/errors';
import logger from '@/lib/utils/logger';
import type { PresenceConnection } from './client';
import { absorbSocketErrors } from './socketErrors';

/** Main process only: a connection to the Discord desktop client over its local socket. */
export function createDiscordConnection(clientId: string, pid: number): PresenceConnection {
  const client = new Client({ clientId });
  const watchSocket = () =>
    absorbSocketErrors(client.transport, (error) => {
      logger.main.info(`Discord connection dropped: ${errorMessage(error)}`);
    });
  // As soon as the socket exists, and again once connected in case that event was missed.
  client.transport.on('open', watchSocket);
  return {
    connect: async () => {
      await client.connect();
      watchSocket();
    },
    setActivity: async (activity) => {
      await client.user?.setActivity(activity, pid);
    },
    clearActivity: async () => {
      await client.user?.clearActivity(pid);
    },
    destroy: () => client.destroy(),
    onDisconnected: (callback) => {
      client.on('disconnected', callback);
    },
  };
}
