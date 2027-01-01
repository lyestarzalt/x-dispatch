/**
 * The file that adds X-Dispatch to Claude Desktop in one step: an MCP bundle
 * (`.mcpb`, a zip with a manifest and a server). Claude Desktop runs local
 * programs only, so the server in the bundle is a bridge of a few lines that
 * passes each message to the app's address. Claude Desktop brings its own
 * Node.js, so the pilot installs nothing else.
 */
import { PROJECT_WEBSITE } from '@/config/links';
import { zipArchive } from '@/lib/utils/zip';
import { ASSISTANT_SERVER_NAME } from './connect';
import type { AssistantAccessStatus } from './types';

export const CLAUDE_BUNDLE_FILE = 'X-Dispatch.mcpb';
const ENTRY_POINT = 'server/index.js';

/** Longer than the app's own limit for one tool call, so the app's answer always arrives first. */
const BRIDGE_TIMEOUT_MS = 180_000;

/**
 * The bridge, as the file Claude Desktop runs. Plain Node.js with no packages:
 * one JSON-RPC message per line on stdin, POSTed to the app, the answer written
 * to stdout. A message the app cannot take gets an error the assistant can read
 * out, never silence.
 */
export const BRIDGE_SOURCE = `'use strict';
const readline = require('node:readline');

const ADDRESS = process.env.XD_URL;
const TOKEN = process.env.XD_TOKEN;
const NOT_RUNNING =
  'X-Dispatch is not running, or AI assistants are off in its Settings. Start X-Dispatch and try again.';
const KEY_CHANGED =
  'X-Dispatch has a new key. In X-Dispatch open Settings, AI assistants, and add it to Claude Desktop again.';

function write(message) {
  process.stdout.write(JSON.stringify(message) + '\\n');
}

function fail(id, text) {
  if (id === undefined || id === null) return;
  write({ jsonrpc: '2.0', id, error: { code: -32000, message: text } });
}

async function forward(line) {
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    return;
  }
  const id = message && !Array.isArray(message) ? message.id : undefined;
  let response;
  try {
    response = await fetch(ADDRESS, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: 'Bearer ' + TOKEN,
        'User-Agent': 'x-dispatch-bridge (Claude Desktop)',
      },
      body: line,
      signal: AbortSignal.timeout(${BRIDGE_TIMEOUT_MS}),
    });
  } catch {
    return fail(id, NOT_RUNNING);
  }
  if (response.status === 401) return fail(id, KEY_CHANGED);
  const text = await response.text();
  // A notification is accepted with an empty answer.
  if (!text && response.ok) return;
  try {
    write(JSON.parse(text));
  } catch {
    fail(id, 'X-Dispatch could not do that.');
  }
}

readline.createInterface({ input: process.stdin }).on('line', (line) => {
  if (line.trim()) void forward(line);
});
`;

type Connection = Pick<AssistantAccessStatus, 'url' | 'token'>;

/** The bundle's manifest (MCPB manifest version 0.3). */
export function claudeBundleManifest(c: Connection, appVersion: string): Record<string, unknown> {
  return {
    manifest_version: '0.3',
    name: ASSISTANT_SERVER_NAME,
    display_name: 'X-Dispatch',
    version: appVersion,
    description: 'Set up and start X-Plane flights in X-Dispatch, and read the running simulator.',
    author: { name: 'X-Dispatch', url: PROJECT_WEBSITE },
    homepage: PROJECT_WEBSITE,
    server: {
      type: 'node',
      entry_point: ENTRY_POINT,
      mcp_config: {
        command: 'node',
        args: [`\${__dirname}/${ENTRY_POINT}`],
        env: { XD_URL: c.url, XD_TOKEN: c.token },
      },
    },
    compatibility: { platforms: ['darwin', 'win32'], runtimes: { node: '>=18.0.0' } },
  };
}

export function buildClaudeBundle(c: Connection, appVersion: string): Buffer {
  return zipArchive([
    {
      name: 'manifest.json',
      data: Buffer.from(JSON.stringify(claudeBundleManifest(c, appVersion), null, 2)),
    },
    { name: ENTRY_POINT, data: Buffer.from(BRIDGE_SOURCE) },
  ]);
}
