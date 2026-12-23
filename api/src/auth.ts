import {
  CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException,
} from '@nestjs/common';
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { q } from './db.js';

export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  return `scrypt$${salt}$${scryptSync(password, salt, 64).toString('hex')}`;
}

const DUMMY = hashPassword(randomBytes(8).toString('hex'));
export function verifyPassword(password: string, stored = DUMMY): boolean {
  const [scheme, salt, hash] = stored.split('$');
  const valid = scheme === 'scrypt' && /^[a-f0-9]{32}$/.test(salt ?? '') && /^[a-f0-9]{128}$/.test(hash ?? '');
  const fallback = DUMMY.split('$');
  const actual = scryptSync(password, valid ? salt : fallback[1], 64);
  const expected = Buffer.from(valid ? hash : fallback[2], 'hex');
  return timingSafeEqual(actual, expected) && valid;
}

function sessionCookie(req: any): string | undefined {
  return /(?:^|;\s*)ecobox_session=([^;]+)/.exec(req.headers.cookie ?? '')?.[1];
}

/** ESP32: `Authorization: Bearer <token>`. Every authed call doubles as a heartbeat. */
@Injectable()
export class DeviceGuard implements CanActivate {
  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest();
    const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
    const [machine] = token ? await q('SELECT id, code FROM machines WHERE api_token_hash = ?', [sha256(token)]) : [];
    if (!machine) throw new UnauthorizedException('Unknown device token');
    await q('UPDATE machines SET last_seen_at = NOW() WHERE id = ?', [machine.id]);
    req.machine = machine;
    return true;
  }
}

/** Staff: HTTP Basic against the admins table. The browser's own login prompt does the UI. */
// ponytail: scrypt runs on every request (~50 ms, blocks the loop); switch to a session cookie when staff count grows.
@Injectable()
export class AdminGuard implements CanActivate {
  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest();
    const b64 = /^Basic (.+)$/.exec(req.headers.authorization ?? '')?.[1];
    const [email, ...rest] = b64 ? Buffer.from(b64, 'base64').toString().split(':') : [];
    const [admin] = email ? await q('SELECT password_hash FROM admins WHERE email = ?', [email]) : [];
    // Always run scrypt, so response time doesn't reveal which emails exist.
    if (!verifyPassword(rest.join(':'), admin?.password_hash) || !admin) {
      ctx.switchToHttp().getResponse().setHeader('WWW-Authenticate', 'Basic realm="ECOBOX"');
      throw new UnauthorizedException();
    }
    return true;
  }
}

/** Website accounts use an opaque, HTTP-only database session rather than browser Basic auth. */
@Injectable()
export class AccountGuard implements CanActivate {
  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest();
    const token = sessionCookie(req);
    const [account] = token ? await q(
      `SELECT a.id, a.email, a.role, a.user_id FROM account_sessions s
       JOIN accounts a ON a.id = s.account_id
       WHERE s.token_hash = ? AND s.expires_at > NOW() AND a.email_verified_at IS NOT NULL
         AND (a.role = 'user' OR a.collector_approved_at IS NOT NULL)`,
      [sha256(token)],
    ) : [];
    if (!account) throw new UnauthorizedException('Please sign in with a verified account.');
    req.account = account;
    return true;
  }
}

@Injectable()
export class CollectorGuard implements CanActivate {
  canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest();
    if (req.account?.role !== 'collector') throw new ForbiddenException('This action is for approved waste collectors.');
    return true;
  }
}
