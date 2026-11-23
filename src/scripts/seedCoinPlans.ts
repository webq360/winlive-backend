import mongoose from 'mongoose';
import dotenv from 'dotenv';
import { CoinPlan } from '../models/CoinPlan';

dotenv.config();

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/winlive';

const INITIAL_REAL_PLANS = [
  {
    name: 'Bronze Starter Pack',
    baseCoins: 100,
    coinSellerBuyingPrice: 0.85,
    coinSellerSellingPrice: 0.99,
    userBuyingPrice: 0.99,
    coinSellerBonusPercentage: 10,
    userBonusPercentage: 0,
    currency: 'USD',
    status: 'active',
    badge: 'Popular',
    description: 'Entry-level package for quick gifting and room interactions.',
    order: 1,
  },
  {
    name: 'Silver Streamer Bundle',
    baseCoins: 550,
    coinSellerBuyingPrice: 4.15,
    coinSellerSellingPrice: 4.99,
    userBuyingPrice: 4.99,
    coinSellerBonusPercentage: 12,
    userBonusPercentage: 5,
    currency: 'USD',
    status: 'active',
    badge: 'Best Value',
    description: 'Value pack with 5% user bonus coins and 12% seller margin.',
    order: 2,
  },
  {
    name: 'Gold Supporter Pack',
    baseCoins: 1150,
    coinSellerBuyingPrice: 8.20,
    coinSellerSellingPrice: 9.99,
    userBuyingPrice: 9.99,
    coinSellerBonusPercentage: 15,
    userBonusPercentage: 8,
    currency: 'USD',
    status: 'active',
    badge: 'Hot Deal',
    description: 'High engagement pack for active PK battle gifting and chat cheers.',
    order: 3,
  },
  {
    name: 'Platinum Fan Choice',
    baseCoins: 3600,
    coinSellerBuyingPrice: 24.50,
    coinSellerSellingPrice: 29.99,
    userBuyingPrice: 29.99,
    coinSellerBonusPercentage: 18,
    userBonusPercentage: 12,
    currency: 'USD',
    status: 'active',
    badge: '20% Extra',
    description: 'Ideal tier for regular supporters and agency members.',
    order: 4,
  },
  {
    name: 'Diamond VIP Treasury',
    baseCoins: 12500,
    coinSellerBuyingPrice: 79.99,
    coinSellerSellingPrice: 99.99,
    userBuyingPrice: 99.99,
    coinSellerBonusPercentage: 20,
    userBonusPercentage: 15,
    currency: 'USD',
    status: 'active',
    badge: 'VIP Elite',
    description: 'Top-tier coin vault with maximum bonuses and bulk seller discount.',
    order: 5,
  },
  {
    name: 'Crown Royal Vault',
    baseCoins: 30000,
    coinSellerBuyingPrice: 199.99,
    coinSellerSellingPrice: 249.99,
    userBuyingPrice: 249.99,
    coinSellerBonusPercentage: 25,
    userBonusPercentage: 20,
    currency: 'USD',
    status: 'active',
    badge: 'Mega Saver',
    description: 'Ultimate coin reserve for high rollers, agencies, and large coin sellers.',
    order: 6,
  },
];

async function seedPlans() {
  try {
    console.log('Connecting to MongoDB:', MONGODB_URI);
    await mongoose.connect(MONGODB_URI);
    console.log('MongoDB connected.');

    // Remove old packages
    const deleted = await CoinPlan.deleteMany({});
    console.log(`Cleared ${deleted.deletedCount} existing coin plans.`);

    // Insert new dual-pricing plans
    const inserted = await CoinPlan.insertMany(INITIAL_REAL_PLANS);
    console.log(`Successfully seeded ${inserted.length} dual-pricing coin plans into database!`);

    for (const plan of inserted) {
      console.log(`- ${plan.name} | User: $${plan.userBuyingPrice} (coins: ${plan.baseCoins}) | Seller: $${plan.coinSellerBuyingPrice} -> sell $${plan.coinSellerSellingPrice}`);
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
