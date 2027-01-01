require('dotenv').config();
const { createClient } = require('redis');
const { execFileSync } = require('node:child_process');
const { mkdirSync } = require('node:fs');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');

const local = 'redis://127.0.0.1:6379';
const configured = process.env.REDIS_URL?.trim();
const production = process.env.NODE_ENV === 'production';
const url = configured || local;

async function ping() {
  const client = createClient({
    url,
    socket: { connectTimeout: 2000, reconnectStrategy: false },
  });
  client.on('error', () => {});
  try {
    await client.connect();
    return (await client.ping()) === 'PONG';
  } catch {
    return false;
  } finally {
    if (client.isOpen) client.destroy();
  }
}

async function main() {
  if (production && !configured) {
    throw Error('Production requires REDIS_URL. For local development use NODE_ENV=development and a development MongoDB database.');
  }
  if (await ping()) return console.log('Redis is ready.');
  if (process.argv.includes('--check') || production || url !== local) {
    throw Error('Redis is unavailable. Check REDIS_URL and the Redis service.');
  }
  if (process.platform === 'win32') {
    const cwd = path.resolve(__dirname, '../.local/redis');
    mkdirSync(cwd, { recursive: true });
    execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', [
      "$ErrorActionPreference = 'Stop'",
      "if (!(Test-Path vendor.zip)) { Invoke-WebRequest -UseBasicParsing https://api.nuget.org/v3-flatcontainer/memuraideveloper/4.1.7/memuraideveloper.4.1.7.nupkg -OutFile vendor.tmp; Move-Item vendor.tmp vendor.zip }",
      "if ((Get-FileHash vendor.zip).Hash -ne '96800A0154E2CE02F61BA614B749A8B81F5A924C20687870394CB3AA86E2F2A4') { throw 'Invalid Memurai archive checksum' }",
      "Expand-Archive vendor.zip -DestinationPath . -Force",
      "$sig = Get-AuthenticodeSignature tools/memurai.exe",
      "if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notlike '*Janea Systems, Inc.*') { throw 'Invalid Memurai signature' }",
      "Start-Process -WindowStyle Hidden -FilePath .\\tools\\memurai.exe -WorkingDirectory $PWD.Path -ArgumentList '--bind 127.0.0.1 --port 6379 --appendonly yes --maxmemory 256mb --maxmemory-policy noeviction --logfile redis.log'",
    ].join('; ')], { cwd, stdio: 'inherit', windowsHide: true });
  } else {
    execFileSync('docker', ['compose', '-f', 'compose.redis.yml', 'up', '-d', 'redis'],
      { cwd: path.resolve(__dirname, '..'), stdio: 'inherit' });
  }
  for (let i = 0; i < 30; i++) {
    await delay(500);
    if (await ping()) return console.log('Local Redis is ready.');
  }
  throw Error('Local Redis failed to start. Check the Redis logs.');
}

main().catch(error => {
  console.error(error instanceof TypeError ? 'Invalid Redis configuration.' : error.message);
  process.exitCode = 1;
});
