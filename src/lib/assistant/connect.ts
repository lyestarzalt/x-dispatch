import type { AssistantAccessStatus } from './types';

/** The name the server gets in an assistant's own list of tools. */
export const ASSISTANT_SERVER_NAME = 'x-dispatch';

type Connection = Pick<AssistantAccessStatus, 'url' | 'token'>;

export const ASSISTANT_CLIENT_IDS = [
  'claude-code',
  'claude-desktop',
  'cursor',
  'vscode',
  'lm-studio',
] as const;
export type AssistantClientId = (typeof ASSISTANT_CLIENT_IDS)[number];

export interface AssistantClient {
  id: AssistantClientId;
  /** Product name, shown as written. */
  label: string;
  /** What the pilot pastes: a terminal command or a block for the app's config file. */
  snippet: (c: Connection) => string;
}

const json = (value: unknown) => JSON.stringify(value, null, 2);
const authHeader = (c: Connection) => `Authorization: Bearer ${c.token}`;

export const ASSISTANT_CLIENTS: readonly AssistantClient[] = [
  {
    id: 'claude-code',
    label: 'Claude Code',
    snippet: (c) =>
      // User scope: available in every folder, not only the one the command ran in.
      `claude mcp add --transport http --scope user ${ASSISTANT_SERVER_NAME} ${c.url} --header "${authHeader(c)}"`,
  },
  {
    id: 'claude-desktop',
    label: 'Claude Desktop',
    // Claude Desktop starts local programs only, so the mcp-remote bridge forwards to the
    // address. The header goes through an environment variable because Claude Desktop on
    // Windows does not keep a space inside an argument (mcp-remote's own README).
    snippet: (c) =>
      json({
        mcpServers: {
          [ASSISTANT_SERVER_NAME]: {
            command: 'npx',
            args: [
              '-y',
              'mcp-remote',
              c.url,
              '--transport',
              'http-only',
              '--header',
              'Authorization:${AUTH_HEADER}',
            ],
            env: { AUTH_HEADER: `Bearer ${c.token}` },
          },
        },
      }),
  },
  {
    id: 'cursor',
    label: 'Cursor',
    snippet: (c) =>
      json({
        mcpServers: {
          [ASSISTANT_SERVER_NAME]: { url: c.url, headers: { Authorization: `Bearer ${c.token}` } },
        },
      }),
  },
  {
    id: 'vscode',
    label: 'VS Code',
    snippet: (c) =>
      json({
        servers: {
          [ASSISTANT_SERVER_NAME]: {
            type: 'http',
            url: c.url,
            headers: { Authorization: `Bearer ${c.token}` },
          },
        },
      }),
  },
  {
    id: 'lm-studio',
    label: 'LM Studio',
    // Local models. LM Studio reads mcp.json in Cursor's notation, so the block is the same.
    snippet: (c) =>
      json({
        mcpServers: {
          [ASSISTANT_SERVER_NAME]: { url: c.url, headers: { Authorization: `Bearer ${c.token}` } },
        },
      }),
  },
];
