import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { sendNotification } from 'web-push';
import { MATERIALS, q } from './db.js';
import { machineStatus } from './public.controller.js';

const log = new Logger('Alerts');
const NAME: Record<(typeof MATERIALS)[number], string> = {
  aluminium_can: 'ກະປ໋ອງອາລູມີນຽມ',
  plastic_bottle: 'ຂວດພລາສຕິກ',
};
const WARN = 80, FULL = 95, EMPTIED = 50; // same 80/95 as the dashboard; below 50 = someone emptied it

/** Send one message to the staff chat. Returns false to retry next minute. */
export async function telegram(text: string): Promise<boolean> {
  const { TELEGRAM_BOT_TOKEN: token, TELEGRAM_CHAT_ID: chat } = process.env;
  if (!token || !chat) { log.log(`(Telegram not set up)\n${text}`); return true; }
  const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chat, text }),
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);
  if (!res?.ok) log.warn(`Telegram send failed: ${res?.status ?? 'no connection'}`); // never log the URL: it holds the token
  return !!res?.ok;
}

/** Web Push to every staff phone that turned alerts on (or just one, by endpoint). Dead ones (404/410) are removed. */
export async function push(text: string, endpoint?: string) {
  const { VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey, VAPID_SUBJECT: subject = 'mailto:admin@ecobox.test' } = process.env;
  if (!publicKey || !privateKey) return;
  const [title, ...body] = text.split('\n');
  const payload = JSON.stringify({ title, body: body.join('\n') });
  const subs = await q(
    `SELECT id, endpoint, p256dh, auth FROM push_subscriptions${endpoint ? ' WHERE endpoint = ?' : ''}`,
    endpoint ? [endpoint] : [],
  );
  await Promise.all(subs.map((s) =>
    sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload,
      { vapidDetails: { subject, publicKey, privateKey }, TTL: 3600, urgency: 'high', timeout: 10_000 })
      .catch(async (e) => {
        if (e.statusCode === 404 || e.statusCode === 410) await q('DELETE FROM push_subscriptions WHERE id = ?', [s.id]); // phone unsubscribed
        else log.warn(`Push failed: ${e.statusCode ?? e.message}`);
      })));
}

/** All channels. Push services queue messages themselves, so only Telegram's answer decides a resend. */
export async function notify(text: string) {
  await push(text);
  return telegram(text);
}

/**
 * Tell staff about NEW problems only: a machine went offline or came back, a bin passed 80% or 95%.
 * What was already sent is kept in machines.alerts, so restarts don't re-send.
 * A bin's level only goes up until it drops below 50%: a noisy sensor around 95% won't spam the chat.
 */
export async function checkAlerts(send = notify) {
  const sent = new Map((await q('SELECT id, alerts FROM machines')).map((m) => [m.id, m.alerts as string]));
  for (const m of await machineStatus()) {
    if (!m.last_seen) continue; // never connected yet: not installed, not an outage
    const before: Record<string, number> = Object.fromEntries(
      (sent.get(m.id) || '').split(',').filter(Boolean).map((kv) => [kv.split(':')[0], Number(kv.split(':')[1])]));
    const now: Record<string, number> = { ...before, offline: m.online ? 0 : 1 };
    const lines: string[] = [];

    if (now.offline && !before.offline)
      lines.push(`🔴 Offline, ເຫັນຄັ້ງສຸດ ${new Date(m.last_seen).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}. ກວດໄຟ ແລະ Wi-Fi.`);
    if (!now.offline && before.offline) lines.push('🟢 ກັບມາ online ແລ້ວ.');

    for (const mat of MATERIALS) {
      const { fill, closed } = m.compartments[mat];
      if (now.offline || closed || fill == null) continue; // stale reading, or staff already know
      now[mat] = fill < EMPTIED ? 0 : Math.max(before[mat] ?? 0, fill >= FULL ? 2 : fill >= WARN ? 1 : 0);
      if (now[mat] > (before[mat] ?? 0))
        lines.push(now[mat] === 2
          ? `🔴 ຖັງ${NAME[mat]} ເຕັມ ${fill}%, ຮັບຂອງບໍ່ໄດ້ແລ້ວ. ໄປເກັບດ່ວນ.`
          : `🟡 ຖັງ${NAME[mat]} ${fill}%. ນັດເວລາໄປເກັບ.`);
    }

    if (lines.length && !(await send(`ECOBOX ${m.code}, ${m.location}\n${lines.join('\n')}`))) continue; // state unchanged = resend
    const alerts = Object.entries(now).filter(([, v]) => v).map(([k, v]) => `${k}:${v}`).join(',');
    if (alerts !== sent.get(m.id)) await q('UPDATE machines SET alerts = ? WHERE id = ?', [alerts, m.id]);
  }
}

// ponytail: one in-process timer; with several API instances, move to @nestjs/schedule + @nestjs/locks.
@Injectable()
export class Alerts implements OnApplicationBootstrap, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  onApplicationBootstrap() {
    if (process.env.NODE_ENV === 'test') return; // tests call checkAlerts() themselves
    this.timer = setInterval(() => checkAlerts().catch((e) => log.error(e)), 60_000); // readings arrive every 60 s
  }
  onModuleDestroy() { clearInterval(this.timer); }
}
