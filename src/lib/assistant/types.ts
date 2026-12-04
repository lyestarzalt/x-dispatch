import type { AssistantClientActivity } from './clients';

/** Shared between main and the Settings section. */
export interface AssistantAccessStatus {
  enabled: boolean;
  running: boolean;
  port: number;
  token: string;
  /** The address an assistant on this PC connects to; empty while stopped. */
  url: string;
  /** Assistants that made a request in the last few minutes. */
  clients: AssistantClientActivity[];
  error?: string;
}

/** The only address the server binds: this PC, never the network. */
export const ASSISTANT_HOST = '127.0.0.1';
export const ASSISTANT_PATH = '/mcp';
