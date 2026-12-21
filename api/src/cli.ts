import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { notify } from './alerts.js';
import { db } from './db.js';
import { resetSchema, saveAdmin, saveMachine, seedDemo } from './seed.js';

const [cmd, a, b] = process.argv.slice(2);

if (cmd === 'machine' && a) {
  const token = await saveMachine(a, b);
  console.log(`Machine ${a} ready. Device token (shown once):\n${token}`);
} else if (cmd === 'admin' && a) {
  process.stdout.write('Password: ');
  const muted = new Writable({ write: (_c, _e, done) => done() }); // don't echo the password
  const rl = createInterface({ input: process.stdin, output: muted, terminal: true });
  await saveAdmin(a, await rl.question(''));
  rl.close();
  console.log(`\nAdmin ${a} saved.`);
} else if (cmd === 'alert-test') {
  console.log(await notify('ECOBOX\nທົດລອງແຈ້ງເຕືອນ. ຖ້າເຫັນຂໍ້ຄວາມນີ້ ແມ່ນຕັ້ງຄ່າຖືກແລ້ວ.') ? 'Sent.' : 'Failed, check TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID.');
} else if (cmd === 'reset') {
  await resetSchema();
  await saveAdmin('admin@ecobox.test', process.env.ECOBOX_ADMIN_PASSWORD || crypto.randomUUID());
  if (process.env.NODE_ENV !== 'production') await seedDemo(); // demo data never outside development
  console.log('Database reset' + (process.env.NODE_ENV !== 'production' ? ' with demo data.' : '.'));
} else {
  console.log('Usage: npm run cli -- machine <code> [location] | admin <email> | alert-test | reset');
}
await db.end();
