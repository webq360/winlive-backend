import { createHash, randomUUID } from 'crypto';
import { mkdir, writeFile, unlink } from 'fs/promises';
import path from 'path';
import type { createClient } from 'redis';
import type { RequestHandler } from 'express';
import { User } from '../models/User';

let cache: ReturnType<typeof createClient>;
export function initializeLiveness(client: typeof cache) { cache = client; }

const folder = path.resolve(__dirname, '../../.local/verification');
export function newOrder() {
  return ['center_face', 'turn_right', 'turn_left'];
}

export async function startScan(userId: string) {
  const id = randomUUID();
  const steps = newOrder();
  await cache.set('scan:' + userId + ':' + id, JSON.stringify({ steps, started: Date.now() }), { EX: 900 });
  return { id, steps };
}

// Motion quality only. Device evidence is untrusted and never grants approval.
export function evaluate(steps: string[], evidence: unknown, elapsed: number) {
  const expected = newOrder();
  if (steps.length !== expected.length || expected.some((step,i) => steps[i] !== step)) return null;
  if (!Array.isArray(evidence) || evidence.length !== steps.length) return null;
  let last = 0;
  let quality = 0;
  for (const [i, code] of steps.entries()) {
    const row = evidence[i];
    if (row?.code !== code || !Number.isInteger(row.endMs) || !Number.isInteger(row.frames)
        || row.frames < 3 || row.endMs - last < 600
        || row.endMs > elapsed + 500 || !Number.isFinite(row.quality)
        || row.quality < 0 || row.quality > 1) return null;
    last = row.endMs;
    quality += row.quality;
  }
  return Math.round(100 * quality / steps.length);
}

export async function acceptRecording(userId: string, id: string, evidence: unknown, file?: Express.Multer.File) {
  if (!file || file.size < 1024 || file.buffer.toString('ascii', 4, 8) !== 'ftyp'
      || !file.buffer.includes(Buffer.from('mdat')) || !file.buffer.includes(Buffer.from('moov'))
      || typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)) return null;
  const raw = await cache.getDel('scan:' + userId + ':' + id);
  if (!raw) return null;
  const { steps, started } = JSON.parse(raw);
  const score = evaluate(steps, evidence, Date.now() - started);
  if (score === null) return null;
  const digest = createHash('sha256').update(file.buffer).digest('hex');
  const fresh = await cache.set('scan:recording:' + digest, '1', { NX: true, EX: 86400 * 30 });
  if (!fresh) return null;
  await mkdir(folder, { recursive: true, mode: 0o700 });
  const filename = path.join(folder, id + '.mp4');
  await writeFile(filename, file.buffer, { flag: 'wx', mode: 0o600 });
  return {
    documents: {
      idType: 'face_verification', verificationMethod: 'local_motion_v2',
      faceVideoUrl: '/api/auth/admin/verifications/' + userId + '/recording',
      recordingId: id, livenessScore: score, livenessPassedSteps: steps,
      stepTimesMs: (evidence as {endMs:number}[]).map(row => row.endMs),
    },
    discard: () => unlink(filename),
  };
}

export const serveRecording: RequestHandler = async (req, res, next) => {
  try {
    const user = await User.findById(req.params.id).select('verificationDocuments.recordingId');
    const id = user?.verificationDocuments?.recordingId;
    if (!id || !/^[a-f0-9-]{36}$/.test(id)) { res.sendStatus(404); return; }
    res.set('Cache-Control', 'private, no-store');
    res.set('X-Content-Type-Options', 'nosniff');
    res.sendFile(id + '.mp4', { root: folder, dotfiles: 'allow', cacheControl: false });
  } catch (err) { next(err); }
};
