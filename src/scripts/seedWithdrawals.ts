import mongoose from 'mongoose';
import dotenv from 'dotenv';
import { Withdrawal } from '../models/Withdrawal';

dotenv.config();

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/winlive';

const INITIAL_WITHDRAWALS = [
  {
    userName: 'Mishti Vibes',
    userEmail: 'mishti.streamer@gmail.com',
    userPhone: '+8801712345678',
    userRole: 'Host',
    amount: 150.0,
    currency: 'USD',
    diamonds: 15000,
    paymentMethod: 'bKash',
    accountName: 'Mishti Akter',
    accountNumber: '01712345678',
    bankName: 'bKash Personal',
    status: 'pending',
    adminNote: 'Waiting for admin verification',
    createdAt: new Date('2026-09-19T14:30:00Z'),
  },
  {
    userName: 'GiftKing BD',
    userEmail: 'giftking@winlive.tv',
    userPhone: '+8801811223344',
    userRole: 'Host',
    amount: 500.0,
    currency: 'USD',
    diamonds: 50000,
    paymentMethod: 'Bank Transfer',
    accountName: 'Tanvir Hossain',
    accountNumber: '11029384756',
    bankName: 'Dutch-Bangla Bank Ltd',
    routingNumber: 'DBBLBDDH',
    swiftCode: 'DBBLBDDHXXX',
    status: 'pending',
    adminNote: 'Requested urgent processing',
    createdAt: new Date('2026-09-19T18:45:00Z'),
  },
  {
    userName: 'Alex Chost Stream',
    userEmail: 'alex.chost@winlive.com',
    userPhone: '+14155552671',
    userRole: 'Host',
    amount: 250.0,
    currency: 'USD',
    diamonds: 25000,
    paymentMethod: 'PayPal',
    accountName: 'Alex Chost',
    accountNumber: 'alex.chost@paypal.com',
    status: 'accepted',
    transactionId: 'TXN-PAYPAL-9827341',
    processedAt: new Date('2026-09-18T11:20:00Z'),
    processedBy: 'Finance Admin',
    adminNote: 'Transferred via PayPal MassPay',
    createdAt: new Date('2026-09-18T09:10:00Z'),
  },
  {
    userName: 'Queen Maya Live',
    userEmail: 'queen.maya@gmail.com',
    userPhone: '+919876543210',
    userRole: 'Host',
    amount: 320.0,
    currency: 'USD',
    diamonds: 32000,
    paymentMethod: 'UPI',
    accountName: 'Maya Sharma',
    accountNumber: 'mayasharma@okaxis',
    status: 'accepted',
    transactionId: 'UPI-REF-88371920',
    processedAt: new Date('2026-09-17T16:00:00Z'),
    processedBy: 'Finance Admin',
    adminNote: 'Payment success via UPI Gateway',
    createdAt: new Date('2026-09-17T12:00:00Z'),
  },
  {
    userName: 'Silent Streamer',
    userEmail: 'silent.stream@gmail.com',
    userPhone: '+8801999887766',
    userRole: 'Host',
    amount: 100.0,
    currency: 'USD',
    diamonds: 10000,
    paymentMethod: 'Nagad',
    accountName: 'Kamrul Hasan',
    accountNumber: '01999887766',
    bankName: 'Nagad Personal',
    status: 'accepted',
    transactionId: 'NAGAD-TXN-449102',
    processedAt: new Date('2026-09-16T15:30:00Z'),
    processedBy: 'Super Admin',
    adminNote: 'Sent via Nagad payout',
    createdAt: new Date('2026-09-16T10:00:00Z'),
  },
  {
    userName: 'Global Talent Agency',
    userEmail: 'finance@globalagency.com',
    userPhone: '+971501234567',
    userRole: 'Agency',
    amount: 1200.0,
    currency: 'USD',
    diamonds: 120000,
    paymentMethod: 'Binance USDT (TRC20)',
    accountName: 'Global Agency Wallet',
    accountNumber: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t',
    walletAddress: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t',
    status: 'pending',
    adminNote: 'Monthly agency commission payout',
    createdAt: new Date('2026-09-20T01:15:00Z'),
  },
  {
    userName: 'FakeAccount Spammer',
    userEmail: 'bot998@spammail.com',
    userPhone: '+19998887777',
    userRole: 'User',
    amount: 80.0,
    currency: 'USD',
    diamonds: 8000,
    paymentMethod: 'PayPal',
    accountName: 'Bot User',
    accountNumber: 'invalid_paypal@spam.com',
    status: 'rejected',
    rejectionReason: 'Suspicious bot activity and unverified identity documents',
    processedAt: new Date('2026-09-15T14:00:00Z'),
    processedBy: 'Security Team',
    adminNote: 'Flagged for fraudulent diamond transfers',
    createdAt: new Date('2026-09-15T08:00:00Z'),
  },
  {
    userName: 'RockStar Singer BD',
    userEmail: 'rockstar.bd@winlive.tv',
    userPhone: '+8801600112233',
    userRole: 'Host',
    amount: 450.0,
    currency: 'USD',
    diamonds: 45000,
    paymentMethod: 'Bank Transfer',
    accountName: 'Rashed Chowdhury',
    accountNumber: '20501928374',
    bankName: 'Islami Bank Bangladesh Ltd',
    routingNumber: 'IBBLBDDH',
    status: 'accepted',
    transactionId: 'BEFTN-20260914-9981',
    processedAt: new Date('2026-09-14T17:20:00Z'),
    processedBy: 'Finance Admin',
    adminNote: 'BEFTN transfer complete',
    createdAt: new Date('2026-09-14T11:00:00Z'),
  },
  {
    userName: 'Suspicious Trader',
    userEmail: 'trader@tempmail.io',
    userPhone: '+447911123456',
    userRole: 'Coin Seller',
    amount: 600.0,
    currency: 'USD',
    diamonds: 60000,
    paymentMethod: 'Binance USDT (TRC20)',
    accountName: 'Unknown',
    accountNumber: 'TTestFakeAddress1234567890',
    walletAddress: 'TTestFakeAddress1234567890',
    status: 'rejected',
    rejectionReason: 'Incorrect wallet format and failed KYC verification',
    processedAt: new Date('2026-09-13T16:45:00Z'),
    processedBy: 'Finance Admin',
    createdAt: new Date('2026-09-13T09:30:00Z'),
  },
];

async function seedWithdrawals() {
  try {
    console.log('Connecting to MongoDB:', MONGODB_URI);
    await mongoose.connect(MONGODB_URI);

    await Withdrawal.deleteMany({});
    const inserted = await Withdrawal.insertMany(INITIAL_WITHDRAWALS);
    console.log(`Seeded ${inserted.length} withdrawal records into database successfully!`);

    await mongoose.disconnect();
    process.exit(0);
  } catch (error) {
    console.error('Error seeding withdrawals:', error);
    process.exit(1);
  }
}

seedWithdrawals();

