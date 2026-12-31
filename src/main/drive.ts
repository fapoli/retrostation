import { setTimeout as sleep } from 'node:timers/promises';
import type { SyncCode } from '../shared.ts';
import type { GameOfSave, Remote, RemoteSave } from './cloud.ts';

/** The app of RetroStation in Google, and where its services are. */
export interface Google {
  id: string;
  secret: string;
  accounts: string;
  api: string;
}

export const GOOGLE = {
  accounts: 'https://oauth2.googleapis.com',
  api: 'https://www.googleapis.com',
};

const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const DEVICE = 'urn:ietf:params:oauth:grant-type:device_code';
const FOLDER = 'application/vnd.google-apps.folder';
const FIELDS = 'id,name,appProperties';
/** How long Google can take to answer, in milliseconds. */
const ANSWER = 30_000;
const SLOWER = 5;

/** The account is no longer connected, for example because it was taken away from Google. */
export class Disconnected extends Error {}

/** The code was not accepted. Its message is for the person who asked for it. */
export class Refused extends Error {}

interface File {
  id: string;
  name: string;
  appProperties?: Record<string, string>;
}

type Answer = Record<string, unknown>;

async function post(url: string, values: Record<string, string>): Promise<Answer> {
  const body = new URLSearchParams(values);
  const answer = await fetch(url, { method: 'POST', body, signal: AbortSignal.timeout(ANSWER) });
  return (await answer.json()) as Answer;
}

/** Asks Google for a code, and waits until it is accepted. Then it returns what keeps it connected. */
export async function connect(
  google: Google,
  signal: AbortSignal,
  onCode: (code: SyncCode) => void,
): Promise<string> {
  const { id, secret, accounts } = google;
  const asked = await post(`${accounts}/device/code`, { client_id: id, scope: SCOPE });
  if (!asked.device_code) throw new Error('Google didn’t give a code.');
  onCode({ code: String(asked.user_code), address: String(asked.verification_url) });
  const end = Date.now() + Number(asked.expires_in) * 1000;
  let every = Number(asked.interval ?? SLOWER);
  while (Date.now() < end) {
    await sleep(every * 1000, undefined, { signal });
    const answer = await post(`${accounts}/token`, {
      client_id: id,
      client_secret: secret,
      device_code: String(asked.device_code),
      grant_type: DEVICE,
    }).catch((): Answer => ({ error: 'authorization_pending' }));
    if (answer.refresh_token) return String(answer.refresh_token);
    if (answer.error === 'slow_down') every += SLOWER;
    else if (answer.error === 'access_denied')
      throw new Refused('It wasn’t accepted on the phone.');
    else if (answer.error === 'expired_token') break;
    else if (answer.error !== 'authorization_pending') throw new Error('Google didn’t connect.');
  }
  throw new Refused('The code expired.');
}

/** The saves of a player in their Google Drive, in a folder of RetroStation. */
export class Drive implements Remote {
  private readonly google: Google;
  /** What keeps the account connected. */
  private readonly key: string;
  private token = { text: '', until: 0 };
  private folder: string | null = null;

  constructor(google: Google, key: string) {
    this.google = google;
    this.key = key;
  }

  async list(): Promise<RemoteSave[]> {
    const files = await this.find('save');
    return files.map((file) => this.saveOf(file));
  }

  async read(file: string): Promise<Uint8Array> {
    const answer = await this.ask(`/drive/v3/files/${file}?alt=media`);
    return new Uint8Array(await answer.arrayBuffer());
  }

  async write(save: Omit<RemoteSave, 'file'>, data: Uint8Array, file?: string) {
    const { title, system, id, version, count, past, hash, at } = save;
    const properties = {
      ...{ retrostation: 'save', save: id, system, version, past, hash },
      ...{ count: String(count), at: String(at) },
    };
    const about = {
      name: `${title}.zip`,
      appProperties: properties,
      ...(file ? {} : { parents: [await this.folderId()] }),
    };
    const edge = `retrostation-${version}`;
    const head =
      `--${edge}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n` +
      `${JSON.stringify(about)}\r\n--${edge}\r\nContent-Type: application/zip\r\n\r\n`;
    const answer = await this.ask(
      `/upload/drive/v3/files${file ? `/${file}` : ''}?uploadType=multipart&fields=${FIELDS}`,
      {
        method: file ? 'PATCH' : 'POST',
        headers: { 'Content-Type': `multipart/related; boundary=${edge}` },
        body: Buffer.concat([Buffer.from(head), data, Buffer.from(`\r\n--${edge}--`)]),
      },
    );
    return this.saveOf((await answer.json()) as File);
  }

  async describe(file: string, { title, system }: GameOfSave): Promise<void> {
    const about = { name: `${title}.zip`, appProperties: { system } };
    await this.ask(`/drive/v3/files/${file}`, this.json('PATCH', about));
  }

  /** Puts a save in the trash of Google Drive. */
  async remove(file: string): Promise<void> {
    await this.ask(`/drive/v3/files/${file}`, this.json('PATCH', { trashed: true }));
  }

  private json(method: string, body: object): RequestInit {
    const headers = { 'Content-Type': 'application/json' };
    return { method, headers, body: JSON.stringify(body) };
  }

  private saveOf({ id: file, name, appProperties = {} }: File): RemoteSave {
    const { save, system = '', version, count, past = '', hash, at } = appProperties;
    const title = name.replace(/\.zip$/, '');
    return {
      ...{ file, title, system, id: save, version, past, hash },
      ...{ count: Number(count), at: Number(at) },
    };
  }

  /** The files of a kind that RetroStation made, the oldest first. */
  private async find(kind: 'save' | 'folder'): Promise<File[]> {
    const files: File[] = [];
    const q = `appProperties has { key='retrostation' and value='${kind}' } and trashed = false`;
    let page = '';
    do {
      const query = new URLSearchParams({
        ...{ q, pageSize: '1000', orderBy: 'createdTime' },
        fields: `nextPageToken,files(${FIELDS})`,
        ...(page ? { pageToken: page } : {}),
      });
      const answer = await this.ask(`/drive/v3/files?${query}`);
      const list = (await answer.json()) as { files: File[]; nextPageToken?: string };
      files.push(...list.files);
      page = list.nextPageToken ?? '';
    } while (page);
    return files;
  }

  private async folderId(): Promise<string> {
    if (this.folder) return this.folder;
    const [found] = await this.find('folder');
    if (found) return (this.folder = found.id);
    const about = {
      name: 'RetroStation',
      mimeType: FOLDER,
      appProperties: { retrostation: 'folder' },
    };
    const answer = await this.ask('/drive/v3/files', this.json('POST', about));
    return (this.folder = ((await answer.json()) as File).id);
  }

  private async tokenNow(): Promise<string> {
    if (Date.now() < this.token.until) return this.token.text;
    const answer = await post(`${this.google.accounts}/token`, {
      client_id: this.google.id,
      client_secret: this.google.secret,
      refresh_token: this.key,
      grant_type: 'refresh_token',
    });
    if (answer.error === 'invalid_grant') throw new Disconnected('Google Drive was disconnected.');
    if (!answer.access_token) throw new Error('Google Drive didn’t answer.');
    const until = Date.now() + (Number(answer.expires_in) - 60) * 1000;
    this.token = { text: String(answer.access_token), until };
    return this.token.text;
  }

  private async ask(path: string, init: RequestInit = {}): Promise<Response> {
    const headers = { ...init.headers, Authorization: `Bearer ${await this.tokenNow()}` };
    const signal = AbortSignal.timeout(ANSWER);
    const answer = await fetch(`${this.google.api}${path}`, { ...init, headers, signal });
    if (answer.status === 401) this.token.until = 0;
    if (!answer.ok) throw new Error(`Google Drive answered ${answer.status}.`);
    return answer;
  }
}
