import {
  BadRequestException, ConflictException, Controller, ForbiddenException, Get, Post,
  Req, Res, ServiceUnavailableException, UnauthorizedException, UseGuards,
} from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { AccountGuard, hashPassword, sha256, verifyPassword } from './auth.js';
import { insert, MATERIALS, q } from './db.js';

const registerSchema = z.object({
  email: z.email().trim().toLowerCase().max(254),
  password: z.string().min(10).max(128),
  role: z.enum(['user', 'collector']),
});
const loginSchema = z.object({
  email: z.email().trim().toLowerCase().max(254),
  password: z.string().min(1).max(128),
});
const emailSchema = z.object({ email: z.email().trim().toLowerCase().max(254) });
const tokenSchema = z.object({ token: z.string().min(20).max(200) });
const SESSION_DAYS = 7;

async function sendVerification(email: string, token: string) {
  const appUrl = (process.env.PUBLIC_APP_URL ?? 'http://localhost:3000').replace(/\/$/, '');
  const url = `${appUrl}/verify-email?token=${encodeURIComponent(token)}`;
  const { RESEND_API_KEY: apiKey, MAIL_FROM: from } = process.env;

  if (!apiKey || !from) {
    if (process.env.NODE_ENV === 'production')
      throw new ServiceUnavailableException('Email verification is not configured. Set RESEND_API_KEY and MAIL_FROM.');
    // No mail service in development: the link goes to the API log, never to the caller (who may not own the address).
    console.log(`Verification link for ${email}: ${url}`);
    return url;
  }

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from,
      to: [email],
      subject: 'Verify your ECOBOX account',
      text: `Verify your ECOBOX account using this link (valid for 24 hours): ${url}`,
      html: `<p>Welcome to ECOBOX.</p><p><a href="${url}">Verify your email address</a></p><p>This link expires in 24 hours.</p>`,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new ServiceUnavailableException(`Verification email could not be sent (mail service ${response.status}).`);
  return undefined;
}

/** The e2e test reads the link from the response; nobody else gets it. */
const testLink = (url?: string) => (url && process.env.NODE_ENV === 'test' ? { verification_url: url } : {});

function cookie(token: string, maxAge: number) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return `ecobox_session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

function tokenFromCookie(req: any) {
  return /(?:^|;\s*)ecobox_session=([^;]+)/.exec(req.headers.cookie ?? '')?.[1];
}

@Controller()
@UseGuards(ThrottlerGuard)
export class AccountController {
  @Post('auth/register')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async register(@Req() req: any, @Res({ passthrough: true }) res: any) {
    if (process.env.NODE_ENV === 'production' && (!process.env.RESEND_API_KEY || !process.env.MAIL_FROM))
      throw new ServiceUnavailableException('Email verification is not configured. Set RESEND_API_KEY and MAIL_FROM.');
    const body = registerSchema.parse(req.body);
    if ((await q('SELECT id FROM accounts WHERE email = ?', [body.email])).length)
      throw new ConflictException('An account already uses this email.');

    const cardCode = randomBytes(16).toString('base64url');
    const userId = await insert('users', { code: cardCode });
    const accountId = await insert('accounts', {
      email: body.email,
      password_hash: hashPassword(body.password),
      role: body.role,
      user_id: userId,
    });
    const token = randomBytes(32).toString('base64url');
    await insert('email_verifications', {
      account_id: accountId,
      token_hash: sha256(token),
      expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000),
    });

    let verificationUrl: string | undefined;
    try {
      verificationUrl = await sendVerification(body.email, token);
    } catch (e) {
      // Undo the sign-up, so trying again doesn't hit "An account already uses this email."
      await q('DELETE FROM accounts WHERE id = ?', [accountId]); // its email_verifications go with it (ON DELETE CASCADE)
      await q('DELETE FROM users WHERE id = ?', [userId]);
      throw e;
    }
    res.status(201);
    return {
      ok: true,
      role: body.role,
      message: body.role === 'collector'
        ? 'Check your email to verify the account. A staff administrator must also approve collector access.'
        : 'Check your email to verify your account.',
      ...testLink(verificationUrl),
    };
  }

  @Post('auth/resend-verification')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async resend(@Req() req: any) {
    const { email } = emailSchema.parse(req.body);
    const [account] = await q('SELECT id, email_verified_at FROM accounts WHERE email = ?', [email]);
    if (!account || account.email_verified_at) return { ok: true };

    await q('DELETE FROM email_verifications WHERE account_id = ?', [account.id]);
    const token = randomBytes(32).toString('base64url');
    await insert('email_verifications', {
      account_id: account.id,
      token_hash: sha256(token),
      expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000),
    });
    const verificationUrl = await sendVerification(email, token);
    return {
      ok: true,
      ...testLink(verificationUrl),
    };
  }

  @Post('auth/verify-email')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async verifyEmail(@Req() req: any) {
    const { token } = tokenSchema.parse(req.body);
    const [verification] = await q(
      `SELECT account_id FROM email_verifications
       WHERE token_hash = ? AND expires_at > NOW()`,
      [sha256(token)],
    );
    if (!verification) throw new BadRequestException('This verification link is invalid or expired. Request a new one.');

    await q('UPDATE accounts SET email_verified_at = NOW() WHERE id = ?', [verification.account_id]);
    await q('DELETE FROM email_verifications WHERE account_id = ?', [verification.account_id]);
    const [account] = await q('SELECT role FROM accounts WHERE id = ?', [verification.account_id]);
    return {
      ok: true,
      role: account.role,
      message: account.role === 'collector'
        ? 'Email verified. Collector access will be available after staff approval.'
        : 'Email verified. You can now sign in.',
    };
  }

  @Post('auth/login')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async login(@Req() req: any, @Res({ passthrough: true }) res: any) {
    const body = loginSchema.parse(req.body);
    const [account] = await q(
      'SELECT id, email, password_hash, role, email_verified_at, collector_approved_at FROM accounts WHERE email = ?',
      [body.email],
    );
    if (!verifyPassword(body.password, account?.password_hash))
      throw new UnauthorizedException('Email or password is incorrect.');
    if (!account.email_verified_at)
      throw new ForbiddenException({ code: 'EMAIL_NOT_VERIFIED', message: 'Please verify your email before signing in.' });
    if (account.role === 'collector' && !account.collector_approved_at)
      throw new ForbiddenException({ code: 'COLLECTOR_PENDING', message: 'Your email is verified. Collector access is waiting for staff approval.' });

    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
    await q('DELETE FROM account_sessions WHERE expires_at <= NOW()');
    await insert('account_sessions', {
      account_id: account.id,
      token_hash: sha256(token),
      expires_at: expiresAt,
    });
    res.setHeader('Set-Cookie', cookie(token, SESSION_DAYS * 24 * 60 * 60));
    return { ok: true, email: account.email, role: account.role };
  }

  @Post('auth/logout')
  async logout(@Req() req: any, @Res({ passthrough: true }) res: any) {
    const token = tokenFromCookie(req);
    if (token) await q('DELETE FROM account_sessions WHERE token_hash = ?', [sha256(token)]);
    res.setHeader('Set-Cookie', cookie('', 0));
    return { ok: true };
  }

  @Get('auth/me')
  @UseGuards(AccountGuard)
  async profile(@Req() req: any) {
    const [account] = await q(
      `SELECT a.id, a.email, a.role, u.code card_code
       FROM accounts a JOIN users u ON u.id = a.user_id WHERE a.id = ?`,
      [req.account.id],
    );
    const [[totals], byMaterial] = await Promise.all([
      q('SELECT COUNT(*) sessions, COALESCE(SUM(points), 0) points FROM collections WHERE user_id = ?', [req.account.user_id]),
      q(
        `SELECT d.material, SUM(d.weight_kg) kg FROM collection_details d
         JOIN collections c ON c.id = d.collection_id WHERE c.user_id = ? GROUP BY d.material`,
        [req.account.user_id],
      ),
    ]);
    return {
      email: account.email,
      role: account.role,
      card_code: account.card_code,
      points: Number(totals.points),
      sessions: totals.sessions,
      kg: Object.fromEntries(MATERIALS.map((material) => [
        material, byMaterial.find((row) => row.material === material)?.kg ?? 0,
      ])),
    };
  }
}
