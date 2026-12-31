import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Google } from '../src/main/drive.ts';

interface Stored {
  id: string;
  name: string;
  appProperties: Record<string, string>;
  data: Buffer;
  trashed: boolean;
}

/** A pretend Google, with the parts of its sign in and of Drive that are used. */
export class FakeGoogle {
  files: Stored[] = [];
  /** What the phone answered to the code. */
  phone: 'waiting' | 'accepted' | 'denied' = 'waiting';
  /** Whether the access was taken away from the Google account. */
  revoked = false;
  online = true;
  /** Called after each upload is stored. */
  onUpload = (): void => {};
  private server: Server = createServer((request, response) => void this.answer(request, response));

  async start(): Promise<Google> {
    await new Promise<void>((resolve) => this.server.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
    return { id: 'app', secret: 'word', accounts: url, api: url };
  }

  stop(): void {
    this.server.closeAllConnections();
    this.server.close();
  }

  saves(): Stored[] {
    return this.files.filter((f) => f.appProperties.retrostation === 'save' && !f.trashed);
  }

  private async answer(request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (!this.online) return void request.socket.destroy();
    const parts: Buffer[] = [];
    for await (const part of request) parts.push(part as Buffer);
    const body = Buffer.concat(parts);
    const { pathname, searchParams } = new URL(request.url!, 'http://fake');
    const send = (status: number, value: unknown): void => {
      response.writeHead(status, { 'Content-Type': 'application/json' });
      response.end(Buffer.isBuffer(value) ? value : JSON.stringify(value));
    };
    const form = new URLSearchParams(body.toString());
    if (pathname === '/device/code') {
      const verification = { verification_url: 'https://www.google.com/device', interval: 0.01 };
      return send(200, { device_code: 'd', user_code: 'ABCD', expires_in: 60, ...verification });
    }
    if (pathname === '/token') {
      if (form.get('client_secret') !== 'word') return send(401, { error: 'invalid_client' });
      if (form.has('device_code')) {
        if (this.phone === 'waiting') return send(428, { error: 'authorization_pending' });
        if (this.phone === 'denied') return send(403, { error: 'access_denied' });
        return send(200, { refresh_token: 'key', access_token: 'token', expires_in: 3600 });
      }
      if (this.revoked) return send(400, { error: 'invalid_grant' });
      return send(200, { access_token: 'token', expires_in: 3600 });
    }
    if (request.headers.authorization !== 'Bearer token') return send(401, {});
    const id = /files\/([^/]+)$/.exec(pathname)?.[1];
    const file = this.files.find((one) => one.id === id);
    if (id && !file) return send(404, {});
    if (request.method === 'GET') {
      if (file) return send(200, file.data);
      const kind = /value='(\w+)'/.exec(searchParams.get('q')!)?.[1];
      const start = Number(searchParams.get('pageToken') ?? 0);
      const found = this.files.filter((f) => !f.trashed && f.appProperties.retrostation === kind);
      const next = start + 2 < found.length ? { nextPageToken: String(start + 2) } : {};
      return send(200, { files: found.slice(start, start + 2), ...next });
    }
    let about = body.toString();
    let data = file?.data ?? Buffer.alloc(0);
    if (pathname.startsWith('/upload/')) {
      const edge = /boundary=(.+)$/.exec(request.headers['content-type']!)![1];
      const first = body.indexOf('\r\n\r\n') + 4;
      const second = body.indexOf(`\r\n--${edge}`, first);
      about = body.toString('utf8', first, second);
      data = body.subarray(
        body.indexOf('\r\n\r\n', second) + 4,
        body.lastIndexOf(`\r\n--${edge}--`),
      );
    }
    const stored = file ?? { id: randomUUID(), name: '', appProperties: {}, data, trashed: false };
    const { appProperties, ...rest } = JSON.parse(about) as Partial<Stored>;
    Object.assign(stored, rest, { data });
    Object.assign(stored.appProperties, appProperties);
    if (!file) this.files.push(stored);
    if (pathname.startsWith('/upload/')) this.onUpload();
    return send(200, stored);
  }
}
