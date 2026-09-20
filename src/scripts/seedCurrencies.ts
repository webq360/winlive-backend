import mongoose from 'mongoose';
import dotenv from 'dotenv';
import { Currency } from '../models/Currency';

dotenv.config();

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/winlive';

const INITIAL_CURRENCIES = [
  {
    name: 'INR',
    symbol: '₹',
    countryCode: 'IN',
    currencyCode: 'INR',
    isDefault: false,
    status: 'active',
  },
  {
    name: 'USD',
    symbol: '$',
    countryCode: 'US',
    currencyCode: 'USD',
    isDefault: true,
    status: 'active',
  },
  {
    name: 'BDT',
    symbol: '৳',
    countryCode: 'BD',
    currencyCode: 'BDT',
    isDefault: false,
    status: 'active',
  },
  {
    name: 'EUR',
    symbol: '€',
    countryCode: 'EU',
    currencyCode: 'EUR',
    isDefault: false,
    status: 'active',
  },
  {
    name: 'GBP',
    symbol: '£',
    countryCode: 'GB',
    currencyCode: 'GBP',
    isDefault: false,
    status: 'active',
  },
  {
    name: 'AED',
    symbol: 'AED',
    countryCode: 'AE',
    currencyCode: 'AED',
    isDefault: false,
    status: 'active',
  },
  {
    name: 'SAR',
    symbol: 'SAR',
    countryCode: 'SA',
    currencyCode: 'SAR',
    isDefault: false,
    status: 'active',
  },
];

async function seedCurrencies() {
  try {
    console.log('Connecting to MongoDB:', MONGODB_URI);
    await mongoose.connect(MONGODB_URI);

    await Currency.deleteMany({});
    const inserted = await Currency.insertMany(INITIAL_CURRENCIES);
    console.log(`Seeded ${inserted.length} currencies into database successfully!`);

    await mongoose.disconnect();
    process.exit(0);
  } catch (error) {
    console.error('Error seeding currencies:', error);
    process.exit(1);
  }
}

seedCurrencies();

