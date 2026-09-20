import mongoose from 'mongoose';
import dotenv from 'dotenv';
import { Recharge } from '../models/Recharge';

dotenv.config();

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/winlive';

const INITIAL_RECHARGES = [
  {
    userName: 'Alex Chost',
    userEmail: 'alex.chost@gmail.com',
    userPhone: '+14155552671',
    userRole: 'User',
    packageName: 'Premium Pack',
    coins: 1000,
    bonusCoins: 200,
    totalCoins: 1200,
    amount: 9.99,
    currency: 'USD',
    paymentMethod: 'Credit Card (Stripe)',
    transactionId: 'TXN-STRIPE-8829104',
    gatewayTransactionId: 'ch_3M42918829104',
    status: 'completed',
    processedAt: new Date('2026-09-19T20:15:00Z'),
    processedBy: 'Stripe Webhook',
    createdAt: new Date('2026-09-19T20:14:00Z'),
  },
  {
    userName: 'Mishti Vibes',
    userEmail: 'mishti.fan@gmail.com',
    userPhone: '+8801712345678',
    userRole: 'Host',
    packageName: 'Standard Viewer Bundle',
    coins: 500,
    bonusCoins: 75,
    totalCoins: 575,
    amount: 4.99,
    currency: 'USD',
    paymentMethod: 'bKash',
    transactionId: 'BKASH-TOP-9928172',
    gatewayTransactionId: 'TRX9928172B',
    paymentPhone: '01712345678',
    status: 'completed',
    processedAt: new Date('2026-09-19T17:30:00Z'),
    processedBy: 'bKash Gateway',
    createdAt: new Date('2026-09-19T17:29:00Z'),
  },
  {
    userName: 'GiftKing BD',
    userEmail: 'giftking@winlive.tv',
    userPhone: '+8801811223344',
    userRole: 'Coin Seller',
    packageName: 'Merchant Gold Mega Reseller',
    coins: 70000,
    bonusCoins: 25000,
    totalCoins: 95000,
    amount: 499.99,
    currency: 'USD',
    paymentMethod: 'Binance USDT (TRC20)',
    transactionId: 'TXN-USDT-900281928',
    gatewayTransactionId: '0x8892189283719283719283',
    status: 'pending',
    adminNote: 'Waiting for blockchain network 12 confirmations',
    createdAt: new Date('2026-09-20T02:00:00Z'),
  },
  {
    userName: 'Queen Maya',
    userEmail: 'queen.maya@gmail.com',
    userPhone: '+919876543210',
    userRole: 'Host',
    packageName: 'Host Daily Booster',
    coins: 1600,
    bonusCoins: 300,
    totalCoins: 1900,
    amount: 14.99,
    currency: 'USD',
    paymentMethod: 'UPI',
    transactionId: 'UPI-TXN-77281920',
    gatewayTransactionId: 'UPI-GATEWAY-9921',
    status: 'completed',
    processedAt: new Date('2026-09-18T15:45:00Z'),
    createdAt: new Date('2026-09-18T15:44:00Z'),
  },
  {
    userName: 'Global Talent Agency',
    userEmail: 'finance@globalagency.com',
    userPhone: '+971501234567',
    userRole: 'Agency',
    packageName: 'Agency Grand Master Bundle',
    coins: 40000,
    bonusCoins: 12000,
    totalCoins: 52000,
    amount: 299.99,
    currency: 'USD',
    paymentMethod: 'Bank Wire Transfer',
    transactionId: 'WIRE-20260918-0019',
    status: 'completed',
    adminNote: 'Verified bank swift credit',
    processedAt: new Date('2026-09-18T12:00:00Z'),
    processedBy: 'Super Admin',
    createdAt: new Date('2026-09-18T09:30:00Z'),
  },
  {
    userName: 'Silent Streamer',
    userEmail: 'silent.stream@gmail.com',
    userPhone: '+8801999887766',
    userRole: 'Host',
    packageName: 'Starter Coin Pack',
    coins: 100,
    bonusCoins: 10,
    totalCoins: 110,
    amount: 0.99,
    currency: 'USD',
    paymentMethod: 'Nagad',
    transactionId: 'NAGAD-TOP-662819',
    paymentPhone: '01999887766',
    status: 'completed',
    processedAt: new Date('2026-09-17T11:20:00Z'),
    createdAt: new Date('2026-09-17T11:19:00Z'),
  },
  {
    userName: 'Unknown Payer',
    userEmail: 'cardfail@test.com',
    userPhone: '+19990001111',
    userRole: 'User',
    packageName: 'Diamond VIP User Bundle',
    coins: 3200,
    bonusCoins: 800,
    totalCoins: 4000,
    amount: 29.99,
    currency: 'USD',
    paymentMethod: 'Credit Card',
    transactionId: 'TXN-FAIL-3391028',
    status: 'failed',
    failureReason: 'Card issuer declined transaction / Insufficient funds',
    processedAt: new Date('2026-09-16T19:00:00Z'),
    createdAt: new Date('2026-09-16T18:59:00Z'),
  },
  {
    userName: 'BD Talent Manager',
    userEmail: 'bdmanager@winlive.tv',
    userPhone: '+8801600112233',
    userRole: 'BD',
    packageName: 'BD Operations Growth Pack',
    coins: 9500,
    bonusCoins: 2200,
    totalCoins: 11700,
    amount: 79.99,
    currency: 'USD',
    paymentMethod: 'Google Pay',
    transactionId: 'GPAY-TOP-11029384',
    status: 'completed',
    processedAt: new Date('2026-09-15T14:10:00Z'),
    createdAt: new Date('2026-09-15T14:09:00Z'),
  },
  {
    userName: 'Pending Merchant User',
    userEmail: 'merchant.pending@gmail.com',
    userPhone: '+8801777000111',
    userRole: 'Coin Seller',
    packageName: 'Merchant Silver Pack',
    coins: 26000,
    bonusCoins: 7500,
    totalCoins: 33500,
    amount: 199.99,
    currency: 'USD',
    paymentMethod: 'Manual Bank Deposit',
    transactionId: 'MANUAL-DEP-991823',
    status: 'pending',
    adminNote: 'User uploaded bank deposit slip #DEP-991823',
    createdAt: new Date('2026-09-20T03:00:00Z'),
  },
];

async function seedRecharges() {
  try {
    console.log('Connecting to MongoDB:', MONGODB_URI);
    await mongoose.connect(MONGODB_URI);

    await Recharge.deleteMany({});
    const inserted = await Recharge.insertMany(INITIAL_RECHARGES);
    console.log(`Seeded ${inserted.length} recharge/topup records into database successfully!`);

    await mongoose.disconnect();
    process.exit(0);
  } catch (error) {
    console.error('Error seeding recharges:', error);
    process.exit(1);
  }
}

seedRecharges();

