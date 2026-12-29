/**
 * Minimal SMTP client, no dependency.
 *
 * The prototype has no mail library and adding one would mean another install
 * step for the demo. What the app needs is small: connect, EHLO, upgrade to TLS
 * when the server offers it, authenticate, hand over one message, quit. That is
 * all this file does, and the message it builds is a plain UTF-8 text/plain
 * message (base64 body, RFC 2047 subject) so Arabic arrives intact.
 *
 * If anything goes wrong the caller gets { ok: false, detail } and the app
 * records the reason; nothing here throws at the caller.
 */
import { connect as netConnect, Socket } from 'node:net';
import { connect as tlsConnect, TLSSocket } from 'node:tls';

export interface SmtpConfig {
  host: string;
  port: number;
  /** Implicit TLS from the first byte (port 465). Port 587 uses STARTTLS instead. */
  secure: boolean;
  user: string | null;
  pass: string | null;
  from: string;
  fromName: string;
  timeoutMs: number;
}

export interface OutgoingAttachment {
  filename: string;
  /** The file itself, as text (the dashboard page the run rendered). */
  content: string;
  contentType: string;
}

export interface OutgoingMail {
  to: string;
  toName: string;
  subject: string;
  text: string;
  /** Files attached to the message, sent as multipart/mixed. */
  attachments?: OutgoingAttachment[];
}

export interface DeliveryResult {
  ok: boolean;
  detail: string;
}

/** Reads the SMTP settings from the environment, or null when no host is set. */
export function smtpConfigFromEnv(env: NodeJS.ProcessEnv = process.env): SmtpConfig | null {
  const host = String(env.SESSIO_SMTP_HOST ?? '').trim();
  if (!host) return null;
  const rawPort = Number(String(env.SESSIO_SMTP_PORT ?? '').trim());
  const port = Number.isFinite(rawPort) && rawPort > 0 ? rawPort : 587;
  const rawSecure = String(env.SESSIO_SMTP_SECURE ?? '').trim().toLowerCase();
  const secure = rawSecure ? rawSecure === 'true' || rawSecure === '1' || rawSecure === 'yes' : port === 465;
  const user = String(env.SESSIO_SMTP_USER ?? '').trim() || null;
  const pass = env.SESSIO_SMTP_PASS ? String(env.SESSIO_SMTP_PASS) : null;
  return {
    host,
    port,
    secure,
    user,
    pass,
    from: String(env.SESSIO_SMTP_FROM ?? 'sessio@sessio.demo').trim(),
    fromName: String(env.SESSIO_SMTP_FROM_NAME ?? 'Sessio').trim(),
    timeoutMs: Number(String(env.SESSIO_SMTP_TIMEOUT_MS ?? '').trim()) || 10000,
  };
}

function base64(value: string): string {
  return Buffer.from(value, 'utf8').toString('base64');
}

/** RFC 2047 encoded word for any header value that is not plain ASCII. */
function encodeHeaderWord(value: string): string {
  // eslint-disable-next-line no-control-regex
  if (/^[\x20-\x7e]*$/.test(value)) return value;
  return '=?UTF-8?B?' + base64(value) + '?=';
}

function formatAddress(name: string, address: string): string {
  const clean = String(name ?? '').replace(/[\r\n"]/g, ' ').trim();
  return clean ? encodeHeaderWord(clean) + ' <' + address + '>' : '<' + address + '>';
}

function rfc2822Date(date: Date): string {
  return date.toUTCString().replace(/GMT$/, '+0000');
}

function wrapBase64(value: string, width = 76): string {
  const out: string[] = [];
  for (let i = 0; i < value.length; i += width) out.push(value.slice(i, i + width));
  return out.join('\r\n');
}

/** Prefix a line that starts with a dot, per RFC 5321. */
function dotStuff(message: string): string {
  return message.split('\r\n').map((line) => (line.startsWith('.') ? '.' + line : line)).join('\r\n');
}

export function buildMessage(config: SmtpConfig, mail: OutgoingMail, now: Date = new Date()): string {
  const body = wrapBase64(base64(mail.text));
  const messageId = 'sessio.' + now.getTime().toString(36) + '.' +
    Math.random().toString(36).slice(2, 8) + '@' + config.from.split('@')[1];
  const attachments = mail.attachments ?? [];
  const boundary = 'sessio-' + now.getTime().toString(36) + '-' + Math.random().toString(36).slice(2, 10);

  const headers = [
    'From: ' + formatAddress(config.fromName, config.from),
    'To: ' + formatAddress(mail.toName, mail.to),
    'Subject: ' + encodeHeaderWord(mail.subject),
    'Date: ' + rfc2822Date(now),
    'Message-ID: <' + messageId + '>',
    'MIME-Version: 1.0',
  ];

  if (attachments.length === 0) {
    headers.push('Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64');
    headers.push('X-Mailer: Sessio automatic run');
    return headers.join('\r\n') + '\r\n\r\n' + body + '\r\n';
  }

  headers.push('Content-Type: multipart/mixed; boundary="' + boundary + '"');
  headers.push('X-Mailer: Sessio automatic run');

  const parts: string[] = [];
  parts.push('--' + boundary);
  parts.push('Content-Type: text/plain; charset=UTF-8');
  parts.push('Content-Transfer-Encoding: base64');
  parts.push('');
  parts.push(body);

  for (const attachment of attachments) {
    parts.push('--' + boundary);
    parts.push('Content-Type: ' + attachment.contentType + '; name="' + attachment.filename + '"');
    parts.push('Content-Disposition: attachment; filename="' + attachment.filename + '"');
    parts.push('Content-Transfer-Encoding: base64');
    parts.push('');
    parts.push(wrapBase64(base64(attachment.content)));
  }
  parts.push('--' + boundary + '--');

  return headers.join('\r\n') + '\r\n\r\n' + parts.join('\r\n') + '\r\n';
}

interface Reply {
  code: number;
  text: string;
}

function withTimeout<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timed out after ' + ms + 'ms waiting for ' + what)), ms);
    if (typeof timer.unref === 'function') timer.unref();
    promise.then(
      (value) => { clearTimeout(timer); resolve(value); },
      (error) => { clearTimeout(timer); reject(error); },
    );
  });
}

/** Queues lines from a socket so a reply can be awaited as one unit. */
class LineReader {
  private buffer = '';
  private lines: string[] = [];
  private waiter: { resolve: (line: string) => void; reject: (error: Error) => void } | null = null;
  private failure: Error | null = null;

  push(chunk: string): void {
    const parts = (this.buffer + chunk).split('\n');
    this.buffer = parts.pop() ?? '';
    for (const raw of parts) this.deliver(raw.replace(/\r$/, ''));
  }

  fail(error: Error): void {
    if (this.failure) return;
    this.failure = error;
    if (this.waiter) {
      const waiter = this.waiter;
      this.waiter = null;
      waiter.reject(error);
    }
  }

  read(): Promise<string> {
    if (this.lines.length > 0) return Promise.resolve(this.lines.shift() as string);
    if (this.failure) return Promise.reject(this.failure);
    return new Promise<string>((resolve, reject) => { this.waiter = { resolve, reject }; });
  }

  private deliver(line: string): void {
    if (this.waiter) {
      const waiter = this.waiter;
      this.waiter = null;
      waiter.resolve(line);
      return;
    }
    this.lines.push(line);
  }
}

class Connection {
  socket: Socket | TLSSocket;
  private reader = new LineReader();

  constructor(socket: Socket | TLSSocket) {
    this.socket = socket;
    this.attach(socket);
  }

  private attach(socket: Socket | TLSSocket): void {
    socket.setEncoding('utf8');
    socket.on('data', (chunk: string) => this.reader.push(chunk));
    socket.on('error', (error: Error) => this.reader.fail(error));
    socket.on('close', () => this.reader.fail(new Error('the server closed the connection')));
  }

  /** Reads one full reply, following continuation lines (250-...). */
  async readReply(timeoutMs: number): Promise<Reply> {
    const lines: string[] = [];
    for (;;) {
      const line = await withTimeout(this.reader.read(), timeoutMs, 'a reply from the mail server');
      lines.push(line);
      const match = /^(\d{3})([ -])/.exec(line);
      if (!match) continue;
      if (match[2] === ' ') return { code: Number(match[1]), text: lines.join(' ') };
    }
  }

  async command(line: string, timeoutMs: number): Promise<Reply> {
    this.socket.write(line + '\r\n');
    return this.readReply(timeoutMs);
  }

  write(data: string): void {
    this.socket.write(data);
  }

  async upgradeToTls(host: string, timeoutMs: number): Promise<void> {
    const raw = this.socket;
    raw.removeAllListeners('data');
    raw.removeAllListeners('error');
    raw.removeAllListeners('close');
    const secure = tlsConnect({ socket: raw, servername: host });
    this.socket = secure;
    this.reader = new LineReader();
    this.attach(secure);
    await withTimeout(new Promise<void>((resolve, reject) => {
      secure.once('secureConnect', resolve);
      secure.once('error', reject);
    }), timeoutMs, 'the TLS handshake');
  }

  close(): void {
    try {
      this.socket.end();
    } catch {
      /* already gone */
    }
  }
}

function firstLine(text: string): string {
  return String(text).split('\n')[0].slice(0, 200);
}

/**
 * Sends one message. Resolves with ok:false and a plain-language reason when the
 * server refuses, the connection drops, or a step times out.
 */
export async function sendMail(
  config: SmtpConfig,
  mail: OutgoingMail,
  now: Date = new Date(),
): Promise<DeliveryResult> {
  const timeout = config.timeoutMs;
  const socket = config.secure
    ? tlsConnect({ host: config.host, port: config.port, servername: config.host })
    : netConnect({ host: config.host, port: config.port });
  const connection = new Connection(socket);
  const where = config.host + ':' + config.port;

  try {
    await withTimeout(new Promise<void>((resolve, reject) => {
      if (config.secure) socket.once('secureConnect', resolve);
      else socket.once('connect', resolve);
      socket.once('error', reject);
    }), timeout, 'the connection to ' + where);

    let reply = await connection.readReply(timeout);
    if (reply.code !== 220) throw new Error('the server refused the greeting: ' + firstLine(reply.text));

    reply = await connection.command('EHLO sessio.local', timeout);
    if (reply.code !== 250) throw new Error('EHLO was refused: ' + firstLine(reply.text));
    let capabilities = reply.text.toLowerCase();

    if (!config.secure && /starttls/.test(capabilities)) {
      reply = await connection.command('STARTTLS', timeout);
      if (reply.code !== 220) throw new Error('STARTTLS was refused: ' + firstLine(reply.text));
      await connection.upgradeToTls(config.host, timeout);
      reply = await connection.command('EHLO sessio.local', timeout);
      if (reply.code !== 250) throw new Error('EHLO after STARTTLS was refused: ' + firstLine(reply.text));
      capabilities = reply.text.toLowerCase();
    }

    if (config.user && config.pass) {
      if (/auth[ =]/.test(capabilities) && /plain/.test(capabilities)) {
        reply = await connection.command('AUTH PLAIN ' + base64('\u0000' + config.user + '\u0000' + config.pass), timeout);
      } else if (/auth[ =]/.test(capabilities)) {
        reply = await connection.command('AUTH LOGIN', timeout);
        if (reply.code !== 334) throw new Error('AUTH LOGIN was refused: ' + firstLine(reply.text));
        reply = await connection.command(base64(config.user), timeout);
        if (reply.code !== 334) throw new Error('the server rejected the username: ' + firstLine(reply.text));
        reply = await connection.command(base64(config.pass), timeout);
      } else {
        throw new Error('the server does not offer authentication, so the login was not used');
      }
      if (reply.code !== 235) throw new Error('authentication failed: ' + firstLine(reply.text));
    }

    reply = await connection.command('MAIL FROM:<' + config.from + '>', timeout);
    if (reply.code !== 250) throw new Error('the sender was refused: ' + firstLine(reply.text));

    reply = await connection.command('RCPT TO:<' + mail.to + '>', timeout);
    if (reply.code !== 250 && reply.code !== 251) {
      throw new Error('the recipient ' + mail.to + ' was refused: ' + firstLine(reply.text));
    }

    reply = await connection.command('DATA', timeout);
    if (reply.code !== 354) throw new Error('the server did not accept the message body: ' + firstLine(reply.text));

    connection.write(dotStuff(buildMessage(config, mail, now)) + '\r\n.\r\n');
    reply = await connection.readReply(timeout);
    if (reply.code !== 250) throw new Error('the message was rejected: ' + firstLine(reply.text));

    try {
      await connection.command('QUIT', 2000);
    } catch {
      /* the message is already accepted; a missing goodbye does not undo it */
    }
    return { ok: true, detail: where + ' accepted the message (' + firstLine(reply.text) + ')' };
  } catch (error) {
    return { ok: false, detail: where + ': ' + String((error as Error).message ?? error) };
  } finally {
    connection.close();
  }
}
