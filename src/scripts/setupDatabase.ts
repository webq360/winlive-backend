import mongoose from 'mongoose';
import dotenv from 'dotenv';
import path from 'path';
import { Admin } from '../models/Admin';

// Load environment variables
const envFile = process.env.NODE_ENV === 'production' ? '.env.production' : '.env';
dotenv.config({ path: path.join(__dirname, `../../${envFile}`) });

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/winlive';

async function setupDatabase() {
  try {
    console.log(`🔄 Setting up database for ${process.env.NODE_ENV || 'development'} environment...`);
    console.log(`📡 Connecting to MongoDB: ${MONGODB_URI.substring(0, 50)}...`);

    await mongoose.connect(MONGODB_URI);
    console.log('✅ Connected to MongoDB');

    // Ensure superadmin user exists
    const adminEmail = 'ownerwinlive@gmail.com';
    const adminPassword = 'mdraj143';
    
    let admin = await Admin.findOne({ email: adminEmail });
    
    if (admin) {
      console.log(`✅ Superadmin already exists: ${adminEmail}`);
    } else {
      admin = new Admin({
        name: 'Owner WinLive',
        email: adminEmail,
        password: adminPassword,
        phone: '+880 1712-345678',
        role: 'superadmin',
        roleTitle: 'Chief Executive & System Owner',
        bio: 'Platform Owner & Super Administrator at WinLive.',
        permissions: ['all', 'users_manage', 'hosts_manage', 'finance_manage', 'settings_manage', 'moderation_manage'],
        status: 'active',
      });
      await admin.save();
      console.log(`✅ Created superadmin: ${adminEmail}`);
    }

    // Log all admins
    const allAdmins = await Admin.find({});
    console.log(`\n📊 Total Admins: ${allAdmins.length}`);
    allAdmins.forEach((a) => {
      console.log(`   - ${a.email} (${a.role}) - ${a.status}`);
    });

    await mongoose.disconnect();
    console.log('\n✅ Database setup completed successfully!');
    process.exit(0);
  } catch (error) {
    console.error('❌ Error setting up database:', error);
    process.exit(1);
  }
}

// Run immediately
setupDatabase();
