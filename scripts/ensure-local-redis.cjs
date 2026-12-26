const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const { createClient } = require('redis');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

async function ping(url) {
  const client = createClient({ url, socket: { connectTimeout: 1000, reconnectStrategy: false } });
  client.on('error', () => {});
  try {
    await client.connect();
    return await client.sendCommand(['PING'], { abortSignal: AbortSignal.timeout(1000) }) === 'PONG';
  } catch { return false; }
  finally { if (client.isOpen) client.destroy(); }
}

async function main() {
  const url = process.env.REDIS_URL?.trim() || 'redis://127.0.0.1:6379';
  if (await ping(url)) { console.log('Redis ready: PONG'); return; }
  if (process.argv.includes('--check')) throw new Error('Redis is not reachable. Run npm run redis:start.');
  const target = new URL(url);
  const isDefaultLocal = target.protocol === 'redis:' && ['127.0.0.1', 'localhost'].includes(target.hostname)
    && (!target.port || target.port === '6379') && !target.username && !target.password;
  if (process.platform !== 'win32' || process.env.NODE_ENV === 'production' || !isDefaultLocal) {
    throw new Error('Configured Redis is unavailable. Start your Redis service or correct REDIS_URL. Automatic startup is limited to local Windows development.');
  }
  const result = spawnSync('powershell.exe', [
    '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'start-local-redis.ps1'),
  ], { stdio: 'inherit', windowsHide: true });
  if (result.error || result.status !== 0) throw new Error('Could not start local Redis. Check the PowerShell output above.');
  for (let attempt = 0; attempt < 20; attempt++) {
    if (await ping(url)) { console.log('Redis ready: PONG'); return; }
    await delay(250);
  }
  throw new Error('Local Redis did not start. Check backend/.local/redis/redis.log.');
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
