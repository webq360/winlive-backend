import { ClientSession, PipelineStage, Types } from 'mongoose';
import { IRoom, Room } from '../models/Room';
import { User } from '../models/User';
import { WalletTransaction } from '../models/WalletTransaction';

type GiftRoom = Pick<IRoom, 'roomId' | 'host' | 'owner'>;

export async function preserveRoomGiftHistory(room: GiftRoom) {
  const hostId = room.host || room.owner;
  if (!hostId) return;
  await WalletTransaction.updateMany(
    {
      referenceId: room.roomId,
      'metadata.roomHostId': { $exists: false },
      'metadata.momentId': { $exists: false },
      $or: [
        { walletType: 'coin', transactionType: 'gift_send' },
        { walletType: 'bean', transactionType: 'gift_receive' },
      ],
    },
    { $set: { 'metadata.roomHostId': String(hostId) } },
  );
}

function getGiftScope(hostId: Types.ObjectId, roomIds: Iterable<string>) {
  return [
    { 'metadata.roomHostId': String(hostId) },
    {
      'metadata.roomHostId': { $exists: false },
      'metadata.momentId': { $exists: false },
      referenceId: { $in: [...roomIds] },
    },
  ];
}

async function getHostRooms(rooms: GiftRoom[], session?: ClientSession) {
  const hosts = new Map<string, { id: Types.ObjectId; roomIds: Set<string> }>();
  for (const room of rooms) {
    const id = room.host || room.owner;
    if (!id) continue;
    const key = String(id);
    let host = hosts.get(key);
    if (!host) {
      host = { id, roomIds: new Set() };
      hosts.set(key, host);
    }
    host.roomIds.add(room.roomId);
  }
  if (!hosts.size) return hosts;

  const ids = [...hosts.values()].map(({ id }) => id);
  const historicalRooms = await Room.find({
    $or: [{ host: { $in: ids } }, { host: null, owner: { $in: ids } }],
  }).select('roomId host owner').session(session ?? null).lean();
  for (const room of historicalRooms) {
    hosts.get(String(room.host || room.owner))?.roomIds.add(room.roomId);
  }
  return hosts;
}

export async function getRoomHostLifetimeBeanTotals(rooms: GiftRoom[], session?: ClientSession) {
  const hosts = await getHostRooms(rooms, session);
  if (!hosts.size) return new Map<string, number>();

  const totals = await WalletTransaction.aggregate<{ _id: Types.ObjectId; beans: number }>([
    {
      $match: {
        walletType: 'bean',
        transactionType: 'gift_receive',
        status: 'completed',
        $or: [...hosts.values()].flatMap(({ id, roomIds }) =>
          getGiftScope(id, roomIds).map((scope) => ({ userId: id, ...scope })),
        ),
      },
    },
    { $group: { _id: '$userId', beans: { $sum: '$amount' } } },
  ]).session(session ?? null);
  return new Map(totals.map(({ _id, beans }) => [String(_id), beans]));
}

export async function getRoomHostLifetimeBeans(room: GiftRoom, session?: ClientSession): Promise<number> {
  const totals = await getRoomHostLifetimeBeanTotals([room], session);
  return totals.get(String(room.host || room.owner)) ?? 0;
}

export async function getRoomHostGifters(
  room: GiftRoom,
  from?: Date,
) {
  const hostId = room.host || room.owner;
  if (!hostId) return [];

  const [hostRooms, host] = await Promise.all([
    getHostRooms([room]),
    User.findById(hostId).select('userId').lean(),
  ]);
  const historicalRoomIds = hostRooms.get(String(hostId))!.roomIds;
  const scope = getGiftScope(hostId, historicalRoomIds);
  const hostIds = [
    String(hostId),
    host?.userId == null ? '' : String(host.userId),
  ].filter(Boolean);
  const dateMatch = from ? { createdAt: { $gte: from } } : {};
  const pipeline: PipelineStage[] = [
    // Older transactions recorded the per-recipient coin amount only through
    // the total debit and the recipient count.
    {
      $match: {
        walletType: 'coin',
        transactionType: 'gift_send',
        status: 'completed',
        'metadata.giftReceiptTracked': { $ne: true },
        'metadata.recipients': { $type: 'array' },
        'metadata.recipients.id': { $in: hostIds },
        $or: scope,
        ...dateMatch,
      },
    },
    {
      $project: {
        gifterId: '$userId',
        name: '$userName',
        coinValue: { $divide: ['$amount', { $size: '$metadata.recipients' }] },
        quantity: { $ifNull: ['$metadata.quantity', 1] },
      },
    },
    // New credits record the exact coin value that went to this recipient.
    {
      $unionWith: {
        coll: WalletTransaction.collection.name,
        pipeline: [
          {
            $match: {
              userId: hostId,
              walletType: 'bean',
              transactionType: 'gift_receive',
              status: 'completed',
              $or: scope,
              'metadata.giftSenderId': { $type: 'objectId' },
              ...dateMatch,
            },
          },
          {
            $project: {
              gifterId: '$metadata.giftSenderId',
              name: '$metadata.senderName',
              coinValue: '$metadata.giftCoins',
              quantity: { $ifNull: ['$metadata.quantity', 1] },
            },
          },
        ],
      },
    },
    ...rankGiftSenders,
  ];
  return WalletTransaction.aggregate(pipeline).allowDiskUse(true);
}

/** Rank settled gift debits from one broadcast, including gifts to guest seats. */
export function getLiveRoomGifters(roomId: string, startedAt: Date) {
  return WalletTransaction.aggregate([
    {
      $match: {
        referenceId: roomId,
        walletType: 'coin',
        transactionType: 'gift_send',
        status: 'completed',
        'metadata.momentId': { $exists: false },
        createdAt: { $gte: startedAt },
      },
    },
    {
      $project: {
        gifterId: '$userId',
        name: '$userName',
        coinValue: '$amount',
        quantity: { $ifNull: ['$metadata.quantity', 1] },
      },
    },
    ...rankGiftSenders,
  ]).allowDiskUse(true);
}

const rankGiftSenders: PipelineStage[] = [
  {
    $group: {
      _id: '$gifterId',
      name: { $first: '$name' },
      totalCoins: { $sum: '$coinValue' },
      giftCount: { $sum: '$quantity' },
    },
  },
  { $sort: { totalCoins: -1, giftCount: -1, _id: 1 } },
  {
    $lookup: {
      from: 'users',
      localField: '_id',
      foreignField: '_id',
      as: 'user',
    },
  },
  { $unwind: { path: '$user', preserveNullAndEmptyArrays: true } },
  {
    $project: {
      _id: 0,
      userId: { $toString: '$_id' },
      name: { $ifNull: ['$user.fullName', { $ifNull: ['$user.username', '$name'] }] },
      avatar: '$user.avatar',
      avatarFrame: { $ifNull: ['$user.equippedFrame.image', '$user.equippedFrame.previewUrl'] },
      gender: '$user.gender',
      totalCoins: 1,
      giftCount: 1,
    },
  },
];
