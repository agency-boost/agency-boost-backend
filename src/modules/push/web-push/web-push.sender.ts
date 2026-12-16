import { Clock } from '@/common/clock/clock.port';
import { PUSH_RULES } from '@/domain/constants';
import { encryptPushPayload } from './aes128gcm';
import { vapidAuthorization, vapidKeyProblem, type VapidKeys } from './vapid';

/** The device a push goes to: the subscription's endpoint and the two keys its payload is encrypted to. */
export interface PushTarget {
  endpoint: string;
  p256dh: string;
  auth: string;
}

/**
 * **What a push carries** (ADR-0300 §6; the security and privacy rules): the title, one line, the app path a tap opens and a
 * tag the phone groups by. Nothing else — no id but the one in the path, no person's name, nothing a member typed.
 */
export interface PushPayload {
  title: string;
  body: string;
  url: string;
  tag: string;
}

/** `sent`: the push service accepted it. `gone`: 404 or 410, the subscription is dead. `failed`: anything else. */
export type PushOutcome = 'sent' | 'gone' | 'failed';

export interface PushResult {
  outcome: PushOutcome;
  status: number | null;
  error?: string;
}

/** How a request reaches the push service: `fetch` in the API, a fake in the specs. */
export abstract class PushTransport {
  abstract post(endpoint: string, body: Buffer, headers: Record<string, string>): Promise<{ status: number; text: string }>;
}

/** A push request may take ten seconds, and no more: a slow push service never holds a run. */
const POST_TIMEOUT_MS = 10_000;

export class FetchPushTransport extends PushTransport {
  async post(endpoint: string, body: Buffer, headers: Record<string, string>): Promise<{ status: number; text: string }> {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: new Uint8Array(body),
      redirect: 'error',
      signal: AbortSignal.timeout(POST_TIMEOUT_MS),
    });
    const text = response.ok ? '' : (await response.text().catch(() => '')).slice(0, 300);
    return { status: response.status, text };
  }
}

/**
 * **The deployment's VAPID keys, or `null`: push is off** (OD-499; ADR-0300 §2). All three of `VAPID_PUBLIC_KEY`,
 * `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT`, or none — `env.validation.ts` refuses a half-written set at boot — so a
 * deployment without them runs exactly as before: no ask sheet, no subscription, no push, and every other notice as it
 * was.
 */
export function vapidKeysFrom(read: (key: string) => string | undefined): VapidKeys | null {
  const publicKey = read('VAPID_PUBLIC_KEY')?.trim();
  const privateKey = read('VAPID_PRIVATE_KEY')?.trim();
  const subject = read('VAPID_SUBJECT')?.trim();
  if (!publicKey || !privateKey || !subject) return null;
  return vapidKeyProblem(publicKey, privateKey) === null ? { publicKey, privateKey, subject } : null;
}

/**
 * **Web Push** (RFC 8030) **with VAPID** (RFC 8292) **and an encrypted payload** (RFC 8291): one POST per device, to the
 * endpoint the browser gave, with the deployment's signature and the payload encrypted to the device's key. The push
 * service delivers it when the phone is reachable, for up to `PUSH_RULES.TTL_SECONDS`.
 */
export class WebPushSender {
  constructor(
    private readonly keys: VapidKeys | null,
    private readonly transport: PushTransport,
    private readonly clock: Clock,
  ) {}

  /** Whether push is on: the keys are configured. */
  get enabled(): boolean {
    return this.keys !== null;
  }

  /** The key a browser subscribes with (`applicationServerKey`), or `null` when push is off. */
  get publicKey(): string | null {
    return this.keys?.publicKey ?? null;
  }

  async send(target: PushTarget, payload: PushPayload): Promise<PushResult> {
    if (!this.keys) return { outcome: 'failed', status: null, error: 'push is off: no VAPID keys' };
    let body: Buffer;
    let authorization: string;
    try {
      body = encryptPushPayload({
        plaintext: Buffer.from(JSON.stringify(payload), 'utf8'),
        uaPublic: Buffer.from(target.p256dh, 'base64url'),
        authSecret: Buffer.from(target.auth, 'base64url'),
      });
      authorization = vapidAuthorization(target.endpoint, this.keys, this.clock.now());
    } catch (err) {
      // A subscription whose keys cannot be used will never work: as dead as one the service called gone.
      return { outcome: 'gone', status: null, error: err instanceof Error ? err.message : String(err) };
    }
    try {
      const { status, text } = await this.transport.post(target.endpoint, body, {
        'Content-Type': 'application/octet-stream',
        'Content-Encoding': 'aes128gcm',
        TTL: String(PUSH_RULES.TTL_SECONDS),
        Urgency: 'normal',
        Authorization: authorization,
      });
      if (status >= 200 && status < 300) return { outcome: 'sent', status };
      if (status === 404 || status === 410) return { outcome: 'gone', status, error: text || undefined };
      return { outcome: 'failed', status, error: text || `HTTP ${status}` };
    } catch (err) {
      return { outcome: 'failed', status: null, error: err instanceof Error ? err.message : String(err) };
    }
  }
}
