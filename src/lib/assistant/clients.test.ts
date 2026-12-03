import { describe, expect, it } from 'vitest';
import { CLIENT_ACTIVE_MS, ClientActivity, clientKind, describeRequest } from './clients';

const init = (name: string) => ({
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: { clientInfo: { name, version: '1' } },
});
const call = { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'get_state' } };

describe('describeRequest', () => {
  it('reads the client name from initialize and spots a tool call', () => {
    expect(describeRequest(init('claude-code'), 'claude-code/2.1')).toEqual({
      key: 'claude-code/2.1',
      name: 'claude-code',
      toolCall: false,
    });
    expect(describeRequest(call, 'claude-code/2.1').toolCall).toBe(true);
  });

  it('survives junk and cuts long or control-character names', () => {
    expect(describeRequest('nope', undefined)).toEqual({
      key: 'unknown',
      name: null,
      toolCall: false,
    });
    expect(describeRequest(init(`a\u0000${'b'.repeat(100)}`), 'x').name).toHaveLength(40);
  });
});

describe('ClientActivity', () => {
  it('lists a client while it is active and drops it after the window', () => {
    const activity = new ClientActivity();
    expect(activity.record(describeRequest(init('claude-code'), 'cc/1'), 1000)).toBe('claude-code');
    activity.record(describeRequest(call, 'cc/1'), 2000);
    activity.record(describeRequest(call, 'cc/1'), 3000);
    expect(activity.active(4000)).toEqual([
      { name: 'claude-code', lastSeenAt: new Date(3000).toISOString(), toolCalls: 2 },
    ]);
    expect(activity.active(3000 + CLIENT_ACTIVE_MS)).toEqual([]);
    expect(activity.totals()).toEqual({ toolCalls: 2, clients: 1 });
  });

  it('announces a client name once', () => {
    const activity = new ClientActivity();
    expect(activity.record(describeRequest(init('cursor'), 'c/1'))).toBe('cursor');
    expect(activity.record(describeRequest(init('cursor'), 'c/1'))).toBeNull();
  });
});

describe('clientKind', () => {
  it('reduces any name to a known kind', () => {
    expect(clientKind('claude-code')).toBe('claude_code');
    expect(clientKind('mcp-remote')).toBe('claude_desktop');
    expect(clientKind('claude-ai')).toBe('claude_desktop');
    expect(clientKind('Cursor')).toBe('cursor');
    expect(clientKind('Visual Studio Code')).toBe('vscode');
    expect(clientKind('LM Studio')).toBe('lm_studio');
    expect(clientKind('lmstudio')).toBe('lm_studio');
    expect(clientKind('some private tool name')).toBe('other');
  });
});
