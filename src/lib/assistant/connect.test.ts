import { describe, expect, it } from 'vitest';
import { ASSISTANT_CLIENTS, type AssistantClientId, assistantOneClick } from './connect';

const CONNECTION = { url: 'http://127.0.0.1:8765/mcp', token: 'abc+/=123' };
const SERVER = { url: CONNECTION.url, headers: { Authorization: 'Bearer abc+/=123' } };

const link = (id: AssistantClientId) =>
  ASSISTANT_CLIENTS.find((client) => client.id === id)?.installLink?.(CONNECTION);

describe('install links', () => {
  it('Cursor: name and the server as base64 JSON, in its published deeplink', () => {
    const url = new URL(link('cursor')!);
    expect(`${url.protocol}//${url.host}${url.pathname}`).toBe(
      'cursor://anysphere.cursor-deeplink/mcp/install'
    );
    expect(url.searchParams.get('name')).toBe('x-dispatch');
    expect(JSON.parse(atob(url.searchParams.get('config')!))).toEqual(SERVER);
  });

  it('LM Studio: name and the server as base64 JSON', () => {
    const url = new URL(link('lm-studio')!);
    expect(`${url.protocol}//${url.host}`).toBe('lmstudio://add_mcp');
    expect(url.searchParams.get('name')).toBe('x-dispatch');
    expect(JSON.parse(atob(url.searchParams.get('config')!))).toEqual(SERVER);
  });

  it('VS Code: the named HTTP server as URL-encoded JSON', () => {
    const prefix = 'vscode:mcp/install?';
    const value = link('vscode')!;
    expect(value.startsWith(prefix)).toBe(true);
    expect(JSON.parse(decodeURIComponent(value.slice(prefix.length)))).toEqual({
      name: 'x-dispatch',
      type: 'http',
      ...SERVER,
    });
  });

  it('keeps base64 padding and plus signs out of the query as written', () => {
    expect(link('cursor')).not.toMatch(/config=[^&]*[+=]/);
  });
});

describe('assistantOneClick', () => {
  it('opens a link for the apps that have one', () => {
    expect(assistantOneClick('cursor', 'linux')).toBe('link');
    expect(assistantOneClick('vscode', 'win32')).toBe('link');
    expect(assistantOneClick('lm-studio', 'darwin')).toBe('link');
  });

  it('hands Claude Desktop a bundle where Claude Desktop exists', () => {
    expect(assistantOneClick('claude-desktop', 'darwin')).toBe('bundle');
    expect(assistantOneClick('claude-desktop', 'win32')).toBe('bundle');
    expect(assistantOneClick('claude-desktop', 'linux')).toBeNull();
  });

  it('leaves Claude Code to its terminal command', () => {
    expect(assistantOneClick('claude-code', 'darwin')).toBeNull();
  });
});
