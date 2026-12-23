import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule, configure } from '../src/app.module.js';
import { createECDH, randomBytes } from 'node:crypto';
import { generateVAPIDKeys, sendNotification } from 'web-push';
import { checkAlerts, push } from '../src/alerts.js';
import { db, q, run, transaction } from '../src/db.js';
import { resetSchema, saveAdmin, saveMachine, seedDemo } from '../src/seed.js';

vi.mock('web-push', async (real) => ({ ...(await real<object>()), sendNotification: vi.fn() })); // no real push service in tests

let app: INestApplication;
beforeAll(async () => {
  await resetSchema();
  app = configure((await Test.createTestingModule({ imports: [AppModule] }).compile()).createNestApplication());
  await app.init();
});
afterAll(async () => { await app.close(); await db.end(); });

it('device deposit flows to the dashboard', async () => {
  const http = () => request(app.getHttpServer());
  const device = { Authorization: `Bearer ${await saveMachine('EB-T1', 'Test bench')}` };
  const event = { event_id: crypto.randomUUID(), items: [{ material: 'aluminium_can', weight_kg: 0.75 }] };

  await http().post('/api/collections').send(event).expect(401);
  await http().post('/api/collections').set({ Authorization: 'Bearer nope' }).send(event).expect(401);
  await http().post('/api/collections').set(device).send(event).expect(201);
  await http().post('/api/collections').set(device).send(event).expect(200, { id: 1, duplicate: true }); // retry
  expect((await q('SELECT COUNT(*) n FROM collections'))[0].n).toBe(1);
  await http().post('/api/collections').set(device)
    .send({ event_id: 'x', items: [{ material: 'glass', weight_kg: -1 }] }).expect(400);
  await http().post('/api/collections').set(device)
    .send({ ...event, event_id: crypto.randomUUID(), collected_at: '2099-01-01T00:00:00Z' }).expect(400);
  await http().post('/api/collections').set(device)
    .send({ event_id: crypto.randomUUID(), items: [{ material: 'cardboard', weight_kg: 0.75 }] }).expect(400);

  await http().post('/api/machines/readings').set(device)
    .send({ readings: [{ compartment: 'aluminium_can', weight_kg: 12.5, fill_level: 96 }] }).expect(201);

  await http().post('/api/machines/readings').set(device) // two people found it full, one walked off
    .send({ readings: [{ compartment: 'aluminium_can', weight_kg: 12.5, fill_level: 96, failed: { full: 2, nothing: 1 } }] }).expect(201);

  await http().get('/api/dashboard/summary').expect(401);
  await saveAdmin('staff@ecobox.test', 'secret-pass');
  const auth = { Authorization: `Basic ${btoa('staff@ecobox.test:secret-pass')}` };
  await http().get('/api/dashboard/summary').set({ Authorization: `Basic ${btoa('staff@ecobox.test:wrong')}` }).expect(401);

  const sum = (await http().get('/api/dashboard/summary').set(auth).expect(200)).body;
  expect(sum.daily.aluminium_can.at(-1)).toBe(0.75);
  expect(sum.sessions).toBe(1);
  expect(sum.failed_attempts).toEqual({ full: 2, closed: 0, nothing: 1, lost: 0 });
  expect(sum.machines[0]).toMatchObject({ online: true, compartments: { aluminium_can: { fill: 96, kg: 12.5 }, plastic_bottle: { fill: null } } });
  expect(Math.abs(Date.parse(sum.machines[0].last_seen) - Date.now())).toBeLessThan(60_000); // stored UTC, read back as UTC

  // Public page: same status, no login, no internal ids.
  const pub = (await http().get('/api/machines').expect(200)).body[0];
  expect(pub.compartments.aluminium_can.fill).toBe(96);
  expect(pub).not.toHaveProperty('id');

  const partner = (await http().post('/api/partners').set(auth).send({ name: 'Paper Co' }).expect(201)).body.id;
  const machine_id = sum.machines[0].id;
  const transfer = { machine_id, partner_id: partner, material: 'aluminium_can', weight_kg: '10' }; // form fields arrive as strings
  await http().post('/api/transfers').set(auth).send({ ...transfer, transferred_at: '2099-01-01' }).expect(400);
  await http().post('/api/transfers').set(auth).send({ ...transfer, partner_id: 999 }).expect(400); // FK, not 500
  const today = new Date().toLocaleDateString('sv');
  const tid = (await http().post('/api/transfers').set(auth).send({ ...transfer, transferred_at: today }).expect(201)).body.id;
  const totals = async () => (await http().get('/api/dashboard/summary').set(auth)).body.transfer_totals;
  expect(await totals()).toEqual({ transferred_kg: 10, confirmed_kg: 0 });
  expect((await http().get('/api/dashboard/summary').set(auth)).body.transfers[0].date).toBe(today); // a day, not a timestamp
  await http().patch(`/api/transfers/${tid}/confirm`).set(auth).send({ confirmed_kg: '9.2' }).expect(200);
  await http().patch('/api/transfers/999/confirm').set(auth).send({ confirmed_kg: 1 }).expect(404);
  expect(await totals()).toEqual({ transferred_kg: 10, confirmed_kg: 9.2 });

  // Staff closes a slot: dashboard + public page show it, the station hears it in its readings reply.
  await http().patch(`/api/machines/${machine_id}/closed`).set(auth).send({ closed: ['glass'] }).expect(400);
  await http().patch('/api/machines/999/closed').set(auth).send({ closed: [] }).expect(404);
  await http().patch(`/api/machines/${machine_id}/closed`).set(auth).send({ closed: ['plastic_bottle'] }).expect(200);
  await http().patch(`/api/machines/${machine_id}/closed`).set(auth).send({ closed: ['plastic_bottle'] }).expect(200); // unchanged is not 404
  expect((await http().get('/api/machines')).body[0].compartments.plastic_bottle.closed).toBe(true);
  expect((await http().post('/api/machines/readings').set(device)
    .send({ readings: [{ compartment: 'plastic_bottle', weight_kg: 1, fill_level: 10 }] }).expect(201)).body.closed).toEqual(['plastic_bottle']);
  await http().patch(`/api/machines/${machine_id}/closed`).set(auth).send({ closed: [] }).expect(200);
  expect((await http().get('/api/machines')).body[0].compartments.plastic_bottle.closed).toBe(false);

  await http().post('/api/inspections').set(auth).send({ machine_id, boxes_inspected: 3, boxes_reused: 5 }).expect(400);
  await http().post('/api/inspections').set(auth).send({ machine_id, boxes_inspected: '5', boxes_reused: '3' }).expect(201);
  expect((await http().get('/api/dashboard/summary').set(auth)).body.boxes).toEqual({ inspected: 5, reused: 3 });
});

it('a failed transaction leaves nothing behind', async () => {
  expect(() => transaction(() => { run("INSERT INTO partners (name) VALUES ('half-done')"); throw new Error('stop'); })).toThrow('stop');
  expect((await q("SELECT COUNT(*) n FROM partners WHERE name = 'half-done'"))[0].n).toBe(0);
});

it('points card: scan, earn, see history; unknown card = guest', async () => {
  const http = () => request(app.getHttpServer());
  const device = { Authorization: `Bearer ${await saveMachine('EB-T2', 'Card bench')}` };
  const { code } = (await http().post('/api/users').expect(201)).body;
  expect(code).toMatch(/^[\w-]{22}$/);

  const deposit = (user_code: string, weight_kg: number) => http().post('/api/collections').set(device)
    .send({ event_id: crypto.randomUUID(), user_code, items: [{ material: 'plastic_bottle', weight_kg }] });
  // Scanner sends the whole QR text (the card URL); the API keeps the last path segment.
  expect((await deposit(`http://ecobox.test/card/${code}`, 1.234).expect(201)).body).toMatchObject({ card: true, points: 12 });
  expect((await deposit(code, 0.25).expect(201)).body).toMatchObject({ card: true, points: 3 });
  expect((await deposit('not-a-card', 2).expect(201)).body).toMatchObject({ card: false, points: 0 }); // still stored

  const card = (await http().get(`/api/users/${code}`).expect(200)).body;
  expect(card).toMatchObject({ points: 15, sessions: 2, kg: { plastic_bottle: 1.484, aluminium_can: 0 } });
  expect(card.history).toHaveLength(2);
  expect(card.history[0]).toMatchObject({ location: 'Card bench', points: 3, items: [{ material: 'plastic_bottle', kg: 0.25 }] });
  await http().get('/api/users/nope').expect(404);
  await http().get(`/api/users/${'x'.repeat(22)}`).expect(404);
});

it('staff alerts: each new problem once, no spam, resend on failure', async () => {
  const device = { Authorization: `Bearer ${await saveMachine('EB-T3', 'Alert bench')}` };
  const fill = (plastic: number) => request(app.getHttpServer()).post('/api/machines/readings').set(device)
    .send({ readings: [{ compartment: 'plastic_bottle', weight_kg: 1, fill_level: plastic }] }).expect(201);
  let msgs: string[] = [];
  const check = async (ok = true) => {
    msgs = [];
    await checkAlerts(async (t) => { if (t.includes('EB-T3')) msgs.push(t); return ok; });
    return msgs.join('\n');
  };

  expect(await check()).toBe(''); // registered, never connected: not an outage
  await fill(85);
  expect(await check()).toMatch(/🟡 ຖັງຂວດພລາສຕິກ 85%/);
  expect(await check()).toBe(''); // already told
  await fill(96);
  expect(await check()).toMatch(/🔴 ຖັງຂວດພລາສຕິກ ເຕັມ 96%/);
  await fill(93); await fill(97); // sensor noise around full
  expect(await check()).toBe('');
  await fill(5); await check(); // emptied
  await fill(82);
  expect(await check()).toMatch(/🟡 ຖັງຂວດພລາສຕິກ 82%/); // a fresh bin warns again

  await q("UPDATE machines SET last_seen_at = NOW() - INTERVAL 10 MINUTE WHERE code = 'EB-T3'");
  expect(await check(false)).toMatch(/Offline/); // Telegram down...
  expect(await check()).toMatch(/Offline/); // ...so it is sent again next minute
  expect(await check()).toBe('');
  await fill(82); // heartbeat
  expect(await check()).toBe('ECOBOX EB-T3, Alert bench\n🟢 ກັບມາ online ແລ້ວ.');
});

it('web push: staff phones subscribe, get alerts, dead ones are dropped', async () => {
  const keys = generateVAPIDKeys();
  process.env.VAPID_PUBLIC_KEY = keys.publicKey;
  process.env.VAPID_PRIVATE_KEY = keys.privateKey;
  await saveAdmin('push@ecobox.test', 'secret-pass');
  const auth = { Authorization: `Basic ${btoa('push@ecobox.test:secret-pass')}` };
  const http = () => request(app.getHttpServer());
  const phone = { p256dh: createECDH('prime256v1').generateKeys('base64url'), auth: randomBytes(16).toString('base64url') };

  await http().get('/api/push/key').expect(401);
  expect((await http().get('/api/push/key').set(auth).expect(200)).body.key).toBe(keys.publicKey);
  await http().post('/api/push').set(auth).send({ endpoint: 'http://evil.test/x', keys: phone }).expect(400); // https only

  // Fake push service: /gone says that phone unsubscribed.
  vi.mocked(sendNotification).mockImplementation(async (sub) => {
    if (sub.endpoint.endsWith('/gone')) throw Object.assign(new Error('Gone'), { statusCode: 410 });
    return { statusCode: 201, body: '', headers: {} };
  });
  const base = 'https://push.example.test';
  await http().post('/api/push').set(auth).send({ endpoint: base + '/ok', keys: phone }).expect(201);
  expect(vi.mocked(sendNotification).mock.calls[0][1]).toMatch(/Alerts are on for this device/); // instant test message
  await q('INSERT INTO push_subscriptions (endpoint, p256dh, auth) VALUES (?, ?, ?)', [base + '/gone', phone.p256dh, phone.auth]);

  vi.mocked(sendNotification).mockClear();
  await push('ECOBOX EB-T9, Bench\n🔴 full');
  const calls = vi.mocked(sendNotification).mock.calls;
  expect(calls.map((c) => c[0].endpoint).sort()).toEqual([base + '/gone', base + '/ok']);
  expect(JSON.parse(calls[0][1] as string)).toEqual({ title: 'ECOBOX EB-T9, Bench', body: '🔴 full' });
  expect(calls[0][2]).toMatchObject({ urgency: 'high', vapidDetails: { publicKey: keys.publicKey } });
  expect((await q('SELECT endpoint FROM push_subscriptions')).map((r) => r.endpoint)).toEqual([base + '/ok']);
});

it('accounts verify email, wait for collector approval, and restrict pickup records by role', async () => {
  const http = () => request(app.getHttpServer());
  const register = async (email: string, role: 'user' | 'collector') => {
    const response = await http().post('/api/auth/register')
      .send({ email, password: 'secure-password-123', role }).expect(201);
    const token = new URL(response.body.verification_url).searchParams.get('token');
    expect(token).toBeTruthy();
    return token!;
  };

  const userToken = await register('person@example.test', 'user');
  await http().post('/api/auth/verify-email').send({ token: userToken }).expect(201);
  const userLogin = await http().post('/api/auth/login')
    .send({ email: 'person@example.test', password: 'secure-password-123' }).expect(201);
  const userCookie = userLogin.headers['set-cookie'][0].split(';')[0];
  const profile = (await http().get('/api/auth/me').set('Cookie', userCookie).expect(200)).body;
  expect(profile).toMatchObject({ email: 'person@example.test', role: 'user', points: 0 });
  await http().post('/api/collector/pickups').set('Cookie', userCookie)
    .send({ machine_id: 1 }).expect(403);

  const collectorToken = await register('collector@example.test', 'collector');
  await http().post('/api/auth/verify-email').send({ token: collectorToken }).expect(201);
  await http().post('/api/auth/login')
    .send({ email: 'collector@example.test', password: 'secure-password-123' })
    .expect(403).expect(({ body }) => expect(body.code).toBe('COLLECTOR_PENDING'));

  const admin = { Authorization: `Basic ${btoa('staff@ecobox.test:secret-pass')}` };
  const pending = (await http().get('/api/admin/collectors/pending').set(admin).expect(200)).body;
  const accountId = pending.find((account: { email: string }) => account.email === 'collector@example.test').id;
  await http().patch(`/api/admin/collectors/${accountId}/approve`).set(admin).expect(200);
  const collectorLogin = await http().post('/api/auth/login')
    .send({ email: 'collector@example.test', password: 'secure-password-123' }).expect(201);
  const collectorCookie = collectorLogin.headers['set-cookie'][0].split(';')[0];
  const stations = (await http().get('/api/collector/stations').set('Cookie', collectorCookie).expect(200)).body;
  const pickup = await http().post('/api/collector/pickups').set('Cookie', collectorCookie)
    .send({ machine_id: stations[0].id, collected_kg: '4.25' }).expect(201);
  expect(pickup.body.message).toMatch(/next sensor reading/);
  expect((await q('SELECT collected_kg FROM pickups WHERE id = ?', [pickup.body.id]))[0].collected_kg).toBe(4.25);
});

it('demo seed lists the requested stations, materials, and partners', async () => {
  await resetSchema();
  await seedDemo();
  const http = () => request(app.getHttpServer());
  const machines = (await http().get('/api/machines').expect(200)).body;
  expect(machines.map((m: { location: string }) => m.location)).toEqual([
    'Landmark Vientain',
    'Luangprabang nightmarket',
    'Vientain train station',
    'Thatluang park',
    'Vatai International Airport',
  ]);
  expect(Object.keys(machines[0].compartments)).toEqual(['aluminium_can', 'plastic_bottle']);
  await saveAdmin('seed-check@ecobox.test', 'secret-pass');
  const auth = { Authorization: `Basic ${btoa('seed-check@ecobox.test:secret-pass')}` };
  const summary = (await http().get('/api/dashboard/summary').set(auth).expect(200)).body;
  expect(summary.partners.map((p: { name: string }) => p.name).sort()).toEqual([
    'Pukham Cave',
    'SyncuLa ຮັບຊື້ເສດເຫຼືອຣີໄຊເຄີນ',
    'pizaa Tropical',
    'Zero Watse Laos',
  ].sort());
}, 30_000);
