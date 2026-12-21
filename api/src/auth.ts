import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { q } from './db.js';

export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  return `scrypt$${salt}$${scryptSync(password, salt, 64).toString('hex')}`;
}

const DUMMY = hashPassword(randomBytes(8).toString('hex'));
function verifyPassword(password: string, stored = DUMMY): boolean {
  const [, salt, hash] = stored.split('$');
  return timingSafeEqual(scryptSync(password, salt, 64), Buffer.from(hash, 'hex'));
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
