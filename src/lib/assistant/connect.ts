import type { AssistantAccessStatus } from './types';

/** The name the server gets in an assistant's own list of tools. */
export const ASSISTANT_SERVER_NAME = 'x-dispatch';

type Connection = Pick<AssistantAccessStatus, 'url' | 'token'>;

export const ASSISTANT_CLIENT_IDS = [
  'claude-desktop',
  'claude-code',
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
  /**
   * The app's own install link: opening it starts the app, which asks the pilot to confirm.
   * Formats are each maker's published one (Cursor "MCP install links", VS Code
   * `vscode:mcp/install`, LM Studio `add_mcp`).
   */
  installLink?: (c: Connection) => string;
}

const json = (value: unknown) => JSON.stringify(value, null, 2);
const authHeader = (c: Connection) => `Authorization: Bearer ${c.token}`;
/** The server as Cursor and LM Studio write it in mcp.json, and as their install links carry it. */
const remoteServer = (c: Connection) => ({
  url: c.url,
  headers: { Authorization: `Bearer ${c.token}` },
});
const base64Param = (value: unknown) => encodeURIComponent(btoa(JSON.stringify(value)));

export const ASSISTANT_CLIENTS: readonly AssistantClient[] = [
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
    id: 'claude-code',
    label: 'Claude Code',
    snippet: (c) =>
      // User scope: available in every folder, not only the one the command ran in.
      `claude mcp add --transport http --scope user ${ASSISTANT_SERVER_NAME} ${c.url} --header "${authHeader(c)}"`,
  },
  {
    id: 'cursor',
    label: 'Cursor',
    snippet: (c) => json({ mcpServers: { [ASSISTANT_SERVER_NAME]: remoteServer(c) } }),
    installLink: (c) =>
      `cursor://anysphere.cursor-deeplink/mcp/install?name=${ASSISTANT_SERVER_NAME}&config=${base64Param(remoteServer(c))}`,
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
    installLink: (c) =>
      `vscode:mcp/install?${encodeURIComponent(
        JSON.stringify({ name: ASSISTANT_SERVER_NAME, type: 'http', ...remoteServer(c) })
      )}`,
  },
  {
    id: 'lm-studio',
    label: 'LM Studio',
    // Local models. LM Studio reads mcp.json in Cursor's notation, so the block is the same.
    snippet: (c) => json({ mcpServers: { [ASSISTANT_SERVER_NAME]: remoteServer(c) } }),
    installLink: (c) =>
      `lmstudio://add_mcp?name=${ASSISTANT_SERVER_NAME}&config=${base64Param(remoteServer(c))}`,
  },
];

/** How X-Dispatch can add itself to an assistant app without the pilot editing a file. */
export type AssistantOneClick = 'link' | 'bundle';

/**
 * 'link' opens the app's install link; 'bundle' hands Claude Desktop an extension file
 * (`claudeBundle.ts`), which exists on macOS and Windows only. Null: the pilot pastes the snippet.
 */
export function assistantOneClick(
  id: AssistantClientId,
  platform: NodeJS.Platform
): AssistantOneClick | null {
  if (id === 'claude-desktop') {
    return platform === 'darwin' || platform === 'win32' ? 'bundle' : null;
  }
  return ASSISTANT_CLIENTS.find((client) => client.id === id)?.installLink ? 'link' : null;
}
