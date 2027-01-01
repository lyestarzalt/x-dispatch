/**
 * Which assistants are using the server. It keeps no sessions, so "connected"
 * means "made a request in the last few minutes".
 */
import { isRecord } from '@/lib/utils/typeGuards';

/** An assistant counts as connected for this long after its last request. */
export const CLIENT_ACTIVE_MS = 5 * 60_000;
const NAME_MAX = 40;

export interface AssistantClientActivity {
  /** What the assistant calls itself ("claude-code"), trimmed; never used as an identifier. */
  name: string;
  lastSeenAt: string;
  toolCalls: number;
}

/** The only client values ever reported in usage statistics. */
export const ASSISTANT_CLIENT_KINDS = [
  'claude_code',
  'claude_desktop',
  'cursor',
  'vscode',
  'lm_studio',
  'other',
] as const;
export type AssistantClientKind = (typeof ASSISTANT_CLIENT_KINDS)[number];

/** The kinds "Add to <app>" exists for, as usage statistics name them. */
export const ASSISTANT_ADD_KINDS = ['claude_desktop', 'cursor', 'vscode', 'lm_studio'] as const;
export type AssistantAddKind = (typeof ASSISTANT_ADD_KINDS)[number];

/** A client's own name reduced to a known kind, so the free text never leaves the app. */
export function clientKind(name: string): AssistantClientKind {
  const n = name.toLowerCase();
  if (n.includes('claude-code') || n.includes('claude code')) return 'claude_code';
  // Claude Desktop reaches a local address through the mcp-remote bridge.
  if (n.includes('mcp-remote') || n.includes('claude')) return 'claude_desktop';
  if (n.includes('cursor')) return 'cursor';
  if (n.includes('visual studio code') || n.includes('vscode')) return 'vscode';
  if (n.includes('lm studio') || n.includes('lmstudio') || n.includes('lm-studio')) {
    return 'lm_studio';
  }
  return 'other';
}

/** What one request says about its sender. */
export function describeRequest(
  message: unknown,
  userAgent: string | undefined
): { key: string; name: string | null; toolCall: boolean } {
  const method = isRecord(message) && typeof message.method === 'string' ? message.method : '';
  let name: string | null = null;
  if (method === 'initialize' && isRecord(message) && isRecord(message.params)) {
    const info = message.params.clientInfo;
    if (isRecord(info) && typeof info.name === 'string') name = clean(info.name);
  }
  return { key: clean(userAgent ?? '') || 'unknown', name, toolCall: method === 'tools/call' };
}

// eslint-disable-next-line no-control-regex
const CONTROL_CHARACTERS = /[\u0000-\u001f]/g;

function clean(text: string): string {
  return text.replace(CONTROL_CHARACTERS, '').trim().slice(0, NAME_MAX);
}

export class ClientActivity {
  private entries = new Map<string, { name: string; lastSeenAt: number; toolCalls: number }>();
  private toolCallTotal = 0;
  private seenNames = new Set<string>();

  /** Records a request; returns the client's name the first time that name is seen. */
  record(
    request: { key: string; name: string | null; toolCall: boolean },
    now = Date.now()
  ): string | null {
    const entry = this.entries.get(request.key) ?? {
      // Until it introduces itself, a client is known by the first word of its user agent.
      name: request.key.split(/[\s/]/)[0] || 'unknown',
      lastSeenAt: now,
      toolCalls: 0,
    };
    if (request.name) entry.name = request.name;
    entry.lastSeenAt = now;
    if (request.toolCall) {
      entry.toolCalls += 1;
      this.toolCallTotal += 1;
    }
    this.entries.set(request.key, entry);
    if (request.name && !this.seenNames.has(request.name)) {
      this.seenNames.add(request.name);
      return request.name;
    }
    return null;
  }

  /** Clients heard from in the last CLIENT_ACTIVE_MS, most recent first. */
  active(now = Date.now()): AssistantClientActivity[] {
    return [...this.entries.values()]
      .filter((entry) => now - entry.lastSeenAt < CLIENT_ACTIVE_MS)
      .sort((a, b) => b.lastSeenAt - a.lastSeenAt)
      .map((entry) => ({
        name: entry.name,
        lastSeenAt: new Date(entry.lastSeenAt).toISOString(),
        toolCalls: entry.toolCalls,
      }));
  }

  /** Totals since the app started, for the session summary. */
  totals(): { toolCalls: number; clients: number } {
    return { toolCalls: this.toolCallTotal, clients: this.seenNames.size };
  }

  clear(): void {
    this.entries.clear();
  }
}
