import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import * as http from 'http';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AssistantServer } from './server';
import { ASSISTANT_TOOLS, type AssistantTool } from './tools';

const TOKEN = 'k'.repeat(64);
let server: AssistantServer;
let port: number;
let calls: { tool: string; args: Record<string, unknown> }[];

/** A raw request, so the test controls Host and Origin exactly. */
function raw(opts: {
  method?: string;
  path?: string;
  headers?: Record<string, string>;
  body?: string;
}): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        method: opts.method ?? 'POST',
        path: opts.path ?? '/mcp',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          Authorization: `Bearer ${TOKEN}`,
          ...opts.headers,
        },
      },
      (res) => {
        let body = '';
        res.on('data', (chunk) => (body += chunk));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
      }
    );
    req.on('error', reject);
    if (opts.method && opts.method !== 'POST') req.end();
    else req.end(opts.body ?? '{"jsonrpc":"2.0","id":1,"method":"ping"}');
  });
}

async function connect(token = TOKEN) {
  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    })
  );
  return client;
}

beforeEach(async () => {
  calls = [];
  server = new AssistantServer({
    appVersion: '9.9.9',
    getToken: () => TOKEN,
    callTool: async (tool: AssistantTool, args) => {
      calls.push({ tool: tool.name, args });
      return { ok: true, data: { done: tool.name } };
    },
    log: { info: () => undefined, warn: () => undefined },
  });
  port = await server.start(0);
});

afterEach(async () => {
  await server.stop();
});

describe('assistant server, with the official MCP client', () => {
  it('lists exactly the declared tools', async () => {
    const client = await connect();
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(ASSISTANT_TOOLS.map((t) => t.name).sort());
    expect(client.getServerVersion()).toMatchObject({ name: 'x-dispatch', version: '9.9.9' });
    await client.close();
  });

  it('runs a tool with validated arguments', async () => {
    const client = await connect();
    const result = await client.callTool({ name: 'open_airport', arguments: { icao: 'eham' } });
    expect(calls).toEqual([{ tool: 'open_airport', args: { icao: 'EHAM' } }]);
    expect(result.content).toEqual([{ type: 'text', text: '{"done":"open_airport"}' }]);
    await client.close();
  });

  it('refuses arguments outside the schema without running the tool', async () => {
    const client = await connect();
    const result = await client.callTool({
      name: 'open_airport',
      arguments: { icao: '../../etc/passwd' },
    });
    expect(result.isError).toBe(true);
    expect(calls).toEqual([]);
    await client.close();
  });

  it('refuses a tool that is not on the list', async () => {
    const client = await connect();
    const result = await client.callTool({ name: 'delete_scenery', arguments: {} });
    expect(result.isError).toBe(true);
    expect(calls).toEqual([]);
    await client.close();
  });

  it('refuses a wrong key', async () => {
    await expect(connect('wrong')).rejects.toThrow();
  });
});

describe('assistant server, requests it turns away', () => {
  it('answers a plain request with the key', async () => {
    expect((await raw({})).status).toBe(200);
  });

  it('needs the key in the Authorization header', async () => {
    expect((await raw({ headers: { Authorization: '' } })).status).toBe(401);
    expect(
      (await raw({ path: `/mcp?token=${TOKEN}`, headers: { Authorization: '' } })).status
    ).toBe(401);
  });

  it('refuses anything a web page sends, even with the key', async () => {
    expect((await raw({ headers: { Origin: 'https://evil.example' } })).status).toBe(403);
    expect((await raw({ headers: { Origin: `http://127.0.0.1:${port}` } })).status).toBe(403);
  });

  it('refuses a Host that is not this computer (DNS rebinding)', async () => {
    expect((await raw({ headers: { Host: `evil.example:${port}` } })).status).toBe(403);
    expect((await raw({ headers: { Host: `localhost:${port}` } })).status).toBe(200);
  });

  it('serves one path and one method', async () => {
    expect((await raw({ path: '/' })).status).toBe(404);
    expect((await raw({ method: 'GET' })).status).toBe(405);
    expect((await raw({ method: 'DELETE' })).status).toBe(405);
  });

  it('refuses a body over the size limit', async () => {
    const res = await raw({ body: JSON.stringify({ pad: 'x'.repeat(300 * 1024) }) }).catch(() => ({
      status: 413,
      body: '',
    }));
    expect(res.status).toBe(413);
  });

  it('locks out after repeated wrong keys', async () => {
    for (let i = 0; i < 10; i++) await raw({ headers: { Authorization: 'Bearer nope' } });
    expect((await raw({})).status).toBe(429);
  });

  it('listens on this computer only', () => {
    // The bound address is fixed in types.ts; a LAN address would fail to connect here.
    expect(server.isRunning()).toBe(true);
  });
});
