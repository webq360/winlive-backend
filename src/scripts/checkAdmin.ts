import mongoose from 'mongoose';
import dotenv from 'dotenv';
import path from 'path';
import { Admin } from '../models/Admin';

dotenv.config({ path: path.join(__dirname, '../../.env') });

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/winlive';

async function checkAdmin() {
  try {
    console.log('🔄 Connecting to MongoDB...');
    await mongoose.connect(MONGODB_URI);
    console.log('✅ Connected to MongoDB');

    // Find admin
    const admin = await Admin.findOne({ email: 'ownerwinlive@gmail.com' }).select('+password');
    
    if (!admin) {
      console.log('❌ Admin not found in database!');
    } else {
      console.log('\n📊 Admin Details:');
      console.log(`- Email: ${admin.email}`);
      console.log(`- Name: ${admin.name}`);
      console.log(`- Role: ${admin.role}`);
      console.log(`- Status: ${admin.status}`);
      console.log(`- Password Hash: ${admin.password?.substring(0, 30)}...`);
      
      // Test password
      console.log('\n🔐 Testing password:');
      const testPasswords = ['mdraj143', 'password123', '123456'];
      
      for (const pwd of testPasswords) {
        const isMatch = await admin.comparePassword(pwd);
        console.log(`- Password "${pwd}": ${isMatch ? '✅ MATCH' : '❌ NO MATCH'}`);
      }
    }

    await mongoose.disconnect();
    console.log('\n✅ Done!');
  } catch (error) {
    console.error('❌ Error:', error);
    process.exit(1);
  }
}

checkAdmin();
