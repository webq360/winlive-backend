import { createHash, randomUUID } from 'crypto';
import mongoose, { ClientSession } from 'mongoose';
import { RoomPayment } from '../models/RoomPayment';
import { RoomActionError } from '../utils/roomActionError';

export function roomPaymentRequestId(value: unknown): string {
  if (value == null) return randomUUID(); // Older app builds did not send a request ID.
  if (typeof value !== 'string' || !/^[\w-]{1,128}$/.test(value)) {
    throw new RoomActionError(400, 'Invalid payment request ID');
  }
  return value;
}

export async function commitRoomPayment<T>(
  key: string[], parameters: unknown, execute: (session: ClientSession) => Promise<T>
): Promise<{ result: T; replayed: boolean }> {
  const id = createHash('sha256').update(JSON.stringify(key)).digest('hex');
  const fingerprint = createHash('sha256').update(JSON.stringify(parameters)).digest('hex');
  const replay = (payment: { fingerprint: string; result?: unknown }) => {
    if (payment.fingerprint !== fingerprint) {
      throw new RoomActionError(409, 'Payment request ID has already been used');
    }
    return { result: payment.result as T, replayed: true };
  };

  try {
    let outcome: { result: T; replayed: boolean } | undefined;
    await mongoose.connection.transaction(async session => {
      const prior = await RoomPayment.findById(id).session(session).lean();
      if (prior) {
        outcome = replay(prior);
        return;
      }
      // Reserve the ID before touching wallets. The reservation is rolled back with the payment.
      const payment = new RoomPayment({ _id: id, fingerprint });
      await payment.save({ session });
      const result = await execute(session);
      payment.result = result;
      await payment.save({ session });
      outcome = { result, replayed: false };
    });
    if (!outcome) throw new Error('Room payment transaction completed without a receipt');
    return outcome;
  } catch (error: any) {
    if (error?.code === 11000) {
      const prior = await RoomPayment.findById(id).lean();
      if (prior) return replay(prior);
    }
    if (error?.code === 20 && /transaction/i.test(String(error.message))) {
      throw new RoomActionError(503, 'Payments are temporarily unavailable');
    }
    throw error;
  }
}
