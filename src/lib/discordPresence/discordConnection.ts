import { Client } from '@xhayper/discord-rpc';
import type { PresenceConnection } from './client';

/** Main process only: a connection to the Discord desktop client over its local socket. */
export function createDiscordConnection(clientId: string, pid: number): PresenceConnection {
  const client = new Client({ clientId });
  return {
    connect: () => client.connect(),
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
