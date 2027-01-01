import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { spawn } from 'child_process';
import * as fs from 'fs';
import * as http from 'http';
import * as os from 'os';
import * as path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { unzip } from '@/lib/utils/unzipFixture';
import { BRIDGE_SOURCE, buildClaudeBundle, claudeBundleManifest } from './claudeBundle';
import { AssistantServer } from './server';
import { ASSISTANT_TOOLS } from './tools';

const CONNECTION = { url: 'http://127.0.0.1:8765/mcp', token: 'abc123' };

describe('buildClaudeBundle', () => {
  it('is a zip with the manifest at its root and the server it names', async () => {
    const files = await unzip(buildClaudeBundle(CONNECTION, '2.35.0'));
    expect(Object.keys(files).sort()).toEqual(['manifest.json', 'server/index.js']);
    expect(JSON.parse(files['manifest.json']!)).toEqual(claudeBundleManifest(CONNECTION, '2.35.0'));
    expect(files['server/index.js']).toBe(BRIDGE_SOURCE);
  });

  it('has every field Claude Desktop requires and carries the address and key', () => {
    const manifest = claudeBundleManifest(CONNECTION, '2.35.0');
    for (const field of ['manifest_version', 'name', 'version', 'description', 'author']) {
      expect(manifest[field], field).toBeTruthy();
    }
    expect(manifest.server).toEqual({
      type: 'node',
      entry_point: 'server/index.js',
      mcp_config: {
        command: 'node',
        args: ['${__dirname}/server/index.js'],
        env: { XD_URL: CONNECTION.url, XD_TOKEN: CONNECTION.token },
      },
    });
  });
});

describe('the bridge Claude Desktop runs', () => {
  const cleanups: (() => void)[] = [];
  afterEach(() => {
    for (const cleanup of cleanups.splice(0)) cleanup();
  });

  /** Runs the bridge as Claude Desktop does and returns the lines it answers with. */
  function runBridge(url: string, token: string, lines: string[], answers: number) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xd-bridge-'));
    const file = path.join(dir, 'index.js');
    fs.writeFileSync(file, BRIDGE_SOURCE);
    const child = spawn(process.execPath, [file], { env: { XD_URL: url, XD_TOKEN: token } });
    cleanups.push(() => {
      child.kill();
      fs.rmSync(dir, { recursive: true, force: true });
    });
    return new Promise<unknown[]>((resolve, reject) => {
      const out: unknown[] = [];
      let buffer = '';
      child.stdout.on('data', (chunk: Buffer) => {
        buffer += chunk.toString('utf8');
        const parts = buffer.split('\n');
        buffer = parts.pop() ?? '';
        for (const part of parts) out.push(JSON.parse(part));
        if (out.length >= answers) resolve(out);
      });
      child.on('error', reject);
      for (const line of lines) child.stdin.write(line + '\n');
    });
  }

  function serve(handler: http.RequestListener): Promise<string> {
    const server = http.createServer(handler);
    cleanups.push(() => server.close());
    return new Promise((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        resolve(`http://127.0.0.1:${(server.address() as { port: number }).port}/mcp`);
      });
    });
  }

  it('passes a request to the app with the key and writes the answer back', async () => {
    const seen: { auth?: string; body: string }[] = [];
    const url = await serve((req, res) => {
      let body = '';
      req.on('data', (chunk: Buffer) => (body += chunk.toString('utf8')));
      req.on('end', () => {
        seen.push({ auth: req.headers.authorization, body });
        const message = JSON.parse(body) as { id?: number };
        if (message.id === undefined) {
          res.writeHead(202).end();
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ jsonrpc: '2.0', id: message.id, result: { ok: true } }, null, 2));
      });
    });
    const notification = JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' });
    const request = JSON.stringify({ jsonrpc: '2.0', id: 7, method: 'tools/list' });
    const answers = await runBridge(url, 'abc123', [notification, request], 1);
    expect(answers).toEqual([{ jsonrpc: '2.0', id: 7, result: { ok: true } }]);
    expect(seen.map((entry) => entry.auth)).toEqual(['Bearer abc123', 'Bearer abc123']);
    expect(seen.map((entry) => entry.body).sort()).toEqual([notification, request].sort());
  });

  it('says X-Dispatch is not running when nothing answers', async () => {
    // A port nothing listens on: bound, read, released.
    const url = await serve(() => undefined);
    cleanups.splice(0).forEach((cleanup) => cleanup());
    const request = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' });
    const [answer] = (await runBridge(url, 'abc123', [request], 1)) as [
      { id: number; error: { message: string } },
    ];
    expect(answer.id).toBe(1);
    expect(answer.error.message).toContain('X-Dispatch is not running');
  });

  it('says the key changed when the app refuses it', async () => {
    const url = await serve((_req, res) => res.writeHead(401).end('Unauthorized'));
    const request = JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
    const [answer] = (await runBridge(url, 'old', [request], 1)) as [
      { id: number; error: { message: string } },
    ];
    expect(answer.error.message).toContain('new key');
  });

  it('lets an assistant that starts local programs use the app: tools listed and called', async () => {
    const token = 'k'.repeat(64);
    const called: string[] = [];
    const server = new AssistantServer({
      appVersion: '9.9.9',
      getToken: () => token,
      callTool: async (tool) => {
        called.push(tool.name);
        return { ok: true, data: { airport: 'EHAM' } };
      },
      log: { info: () => undefined, warn: () => undefined },
    });
    const port = await server.start(0);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xd-bridge-'));
    const file = path.join(dir, 'index.js');
    fs.writeFileSync(file, BRIDGE_SOURCE);
    const client = new Client({ name: 'claude-ai', version: '1.0.0' });
    cleanups.push(() => {
      void client.close();
      void server.stop();
      fs.rmSync(dir, { recursive: true, force: true });
    });
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [file],
        env: { XD_URL: `http://127.0.0.1:${port}/mcp`, XD_TOKEN: token },
      })
    );
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual(
      ASSISTANT_TOOLS.map((tool) => tool.name).sort()
    );
    const result = await client.callTool({ name: 'get_state', arguments: {} });
    expect(result.isError).toBeFalsy();
    expect(called).toEqual(['get_state']);
  });
});
