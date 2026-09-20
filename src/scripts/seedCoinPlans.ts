import mongoose from 'mongoose';
import dotenv from 'dotenv';
import { CoinPlan, UserTypeTarget } from '../models/CoinPlan';

dotenv.config();

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/winlive';

const INITIAL_REAL_PLANS = [
  // --- Regular Users ---
  {
    name: 'Starter Coin Pack',
    userType: 'user' as UserTypeTarget,
    price: 0.99,
    coins: 100,
    bonus: 10,
    currency: 'USD',
    status: 'active',
    badge: 'Popular',
    description: 'Beginner package for stream viewers and quick gifting in live rooms.',
    order: 1,
  },
  {
    name: 'Standard Viewer Bundle',
    userType: 'user' as UserTypeTarget,
    price: 4.99,
    coins: 500,
    bonus: 75,
    currency: 'USD',
    status: 'active',
    badge: 'Best Value',
    description: 'Great value with 15% extra bonus coins for room interactions.',
    order: 2,
  },
  {
    name: 'Premium Fan Pack',
    userType: 'user' as UserTypeTarget,
    price: 9.99,
    coins: 1000,
    bonus: 200,
    currency: 'USD',
    status: 'active',
    badge: '20% Extra',
    description: 'Ideal package for active chat members and dedicated fans.',
    order: 3,
  },
  {
    name: 'Diamond VIP User Bundle',
    userType: 'user' as UserTypeTarget,
    price: 29.99,
    coins: 3200,
    bonus: 800,
    currency: 'USD',
    status: 'active',
    badge: 'VIP Deal',
    description: 'High volume coin pack with 25% bonus coins included.',
    order: 4,
  },

  // --- Hosts ---
  {
    name: 'Host Daily Booster',
    userType: 'host' as UserTypeTarget,
    price: 14.99,
    coins: 1600,
    bonus: 300,
    currency: 'USD',
    status: 'active',
    badge: 'Host Deal',
    description: 'Special discounted coin pack for verified streamers and hosts.',
    order: 5,
  },
  {
    name: 'Broadcaster Super Pack',
    userType: 'host' as UserTypeTarget,
    price: 49.99,
    coins: 5800,
    bonus: 1200,
    currency: 'USD',
    status: 'active',
    badge: 'Host Exclusive',
    description: 'Maximize room giveaways, PK battles, and follower rewards.',
    order: 6,
  },

  // --- Agency ---
  {
    name: 'Agency Starter Allocation',
    userType: 'agency' as UserTypeTarget,
    price: 99.99,
    coins: 12500,
    bonus: 3000,
    currency: 'USD',
    status: 'active',
    badge: 'Agency Pro',
    description: 'Bulk coin distribution package for registered agency leaders.',
    order: 7,
  },
  {
    name: 'Agency Grand Master Bundle',
    userType: 'agency' as UserTypeTarget,
    price: 299.99,
    coins: 40000,
    bonus: 12000,
    currency: 'USD',
    status: 'active',
    badge: '30% Bonus',
    description: 'High-volume tier for large agencies managing multiple hosts.',
    order: 8,
  },

  // --- Coin Sellers / Merchants ---
  {
    name: 'Merchant Silver Pack',
    userType: 'coin_seller' as UserTypeTarget,
    price: 199.99,
    coins: 26000,
    bonus: 7500,
    currency: 'USD',
    status: 'active',
    badge: 'Reseller Standard',
    description: 'Official verified coin seller wholesale package.',
    order: 9,
  },
  {
    name: 'Merchant Gold Mega Reseller',
    userType: 'coin_seller' as UserTypeTarget,
    price: 499.99,
    coins: 70000,
    bonus: 25000,
    currency: 'USD',
    status: 'active',
    badge: 'Merchant VIP',
    description: 'Maximum profit margin wholesale package for top coin merchants.',
    order: 10,
  },

  // --- BD (Business Development) ---
  {
    name: 'BD Operations Growth Pack',
    userType: 'bd' as UserTypeTarget,
    price: 79.99,
    coins: 9500,
    bonus: 2200,
    currency: 'USD',
    status: 'active',
    badge: 'BD Special',
    description: 'Empowers BD teams to onboard talent and host promotional events.',
    order: 11,
  },

  // --- BDM (Business Development Manager) ---
  {
    name: 'BDM Executive Master Plan',
    userType: 'bdm' as UserTypeTarget,
    price: 199.99,
    coins: 25000,
    bonus: 6500,
    currency: 'USD',
    status: 'active',
    badge: 'Executive',
    description: 'Designed for BDM leadership team coin pool and management.',
    order: 12,
  },
];

async function seedPlans() {
  try {
    console.log('Connecting to MongoDB:', MONGODB_URI);
    await mongoose.connect(MONGODB_URI);
    console.log('MongoDB connected.');

    // Remove old/mock packages
    const deleted = await CoinPlan.deleteMany({});
    console.log(`Cleared ${deleted.deletedCount} existing coin plans.`);

    // Insert rich real plans
    const inserted = await CoinPlan.insertMany(INITIAL_REAL_PLANS);
    console.log(`Successfully seeded ${inserted.length} real coin plans into database!`);

    for (const plan of inserted) {
      console.log(`- [${plan.userType.toUpperCase()}] ${plan.name} | ${plan.currency} ${plan.price} -> ${plan.coins} coins (+${plan.bonus} bonus)`);
    }

    await mongoose.disconnect();
    console.log('MongoDB disconnected. Seeding completed.');
    process.exit(0);
  } catch (error) {
    console.error('Error seeding coin plans:', error);
    process.exit(1);
  }
}

seedPlans();

