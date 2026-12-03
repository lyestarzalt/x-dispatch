/**
 * The local server behind "AI assistants": Model Context Protocol over HTTP.
 *
 * It is reachable from this PC only and from programs only:
 * - binds 127.0.0.1, never a network address;
 * - refuses any request a web page could send (an `Origin` header, or a
 *   `Host` that is not this address), which closes DNS rebinding and
 *   cross-site requests;
 * - needs the token in the `Authorization` header, never in the URL;
 * - reads at most MAX_BODY_BYTES.
 *
 * Past those checks the request goes to the official MCP SDK, which says to
 * do host and origin checks in front of it, as here.
 */
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import * as http from 'http';
import { RemoteAuth } from '@/lib/remote/auth';
import { type McpContext, createMcpServer } from './mcpServer';
import { ASSISTANT_HOST, ASSISTANT_PATH } from './types';

const MAX_BODY_BYTES = 256 * 1024;

export interface AssistantServerOptions extends McpContext {
  getToken: () => string;
  /** Every request that passed the checks, for the list of connected assistants. */
  onRequest?: (message: unknown, userAgent: string | undefined) => void;
  log: { info: (msg: string) => void; warn: (msg: string) => void };
}

export function bearerToken(req: http.IncomingMessage): string | null {
  const header = req.headers.authorization ?? '';
  const match = /^Bearer\s+(\S+)$/i.exec(header);
  return match ? match[1]! : null;
}

/** Why a request is turned away before its token is looked at; null lets it through. */
export function refusal(
  req: http.IncomingMessage,
  port: number
): { status: number; text: string } | null {
  // Programs do not send Origin; browsers always do on a cross-site POST.
  if (req.headers.origin !== undefined) return { status: 403, text: 'Forbidden' };
  const host = req.headers.host;
  if (host !== `${ASSISTANT_HOST}:${port}` && host !== `localhost:${port}`) {
    return { status: 403, text: 'Forbidden' };
  }
  const path = new URL(req.url ?? '/', 'http://local').pathname;
  if (path !== ASSISTANT_PATH) return { status: 404, text: 'Not Found' };
  // No server-initiated stream and no sessions, so GET and DELETE have nothing to do.
  if (req.method !== 'POST') return { status: 405, text: 'Method Not Allowed' };
  return null;
}

function readBody(req: http.IncomingMessage): Promise<string | null> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        resolve(null);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', () => resolve(null));
  });
}

export class AssistantServer {
  private httpServer: http.Server | null = null;
  private auth: RemoteAuth;
  private port = 0;

  constructor(private opts: AssistantServerOptions) {
    this.auth = new RemoteAuth(opts.getToken, bearerToken);
  }

  /** Resolves with the bound port. */
  start(port: number): Promise<number> {
    const server = http.createServer((req, res) => void this.handle(req, res));
    this.httpServer = server;
    return new Promise((resolve, reject) => {
      server.once('error', (err) => {
        this.httpServer = null;
        reject(err);
      });
      server.listen(port, ASSISTANT_HOST, () => {
        this.port = (server.address() as { port: number }).port;
        this.opts.log.info(`Assistant server listening on ${ASSISTANT_HOST}:${this.port}`);
        resolve(this.port);
      });
    });
  }

  async stop(): Promise<void> {
    const server = this.httpServer;
    this.httpServer = null;
    if (!server) return;
    await new Promise<void>((resolve) => {
      server.closeAllConnections?.();
      server.close(() => resolve());
    });
  }

  isRunning(): boolean {
    return this.httpServer !== null;
  }

  private async handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const send = (status: number, body?: unknown, headers: Record<string, string> = {}) => {
      if (body === undefined) {
        res.writeHead(status, headers);
        res.end();
        return;
      }
      const text = typeof body === 'string' ? body : JSON.stringify(body);
      res.writeHead(status, {
        'Content-Type': typeof body === 'string' ? 'text/plain' : 'application/json',
        ...headers,
      });
      res.end(text);
    };

    const refused = refusal(req, this.port);
    if (refused) {
      this.opts.log.warn(`Assistant server: refused ${req.method} ${refused.status}`);
      send(refused.status, refused.text, refused.status === 405 ? { Allow: 'POST' } : {});
      return;
    }
    const outcome = this.auth.check(req);
    if (outcome !== 'ok') {
      this.opts.log.warn(`Assistant server: ${outcome} request`);
      send(outcome === 'rate-limited' ? 429 : 401, 'Unauthorized');
      return;
    }

    const raw = await readBody(req);
    if (raw === null) {
      send(413, 'Payload Too Large');
      return;
    }
    let message: unknown;
    try {
      message = JSON.parse(raw);
    } catch {
      send(400, 'Bad Request');
      return;
    }
    this.opts.onRequest?.(message, req.headers['user-agent']);
    // No sessions: each request gets its own protocol server, answered as plain JSON.
    const mcp = createMcpServer(this.opts);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    res.on('close', () => {
      void transport.close();
      void mcp.close();
    });
    try {
      await mcp.connect(transport);
      await transport.handleRequest(req, res, message);
    } catch (err) {
      this.opts.log.warn(`Assistant server: request failed: ${(err as Error).message}`);
      if (!res.headersSent) send(500, 'Internal Server Error');
    }
  }
}
