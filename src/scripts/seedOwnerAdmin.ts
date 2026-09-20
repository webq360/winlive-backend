import mongoose from 'mongoose';
import dotenv from 'dotenv';
import path from 'path';
import { Admin } from '../models/Admin';

dotenv.config({ path: path.join(__dirname, '../../.env') });

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/winlive';

async function seedOwner() {
  try {
    await mongoose.connect(MONGODB_URI);
    console.log('Connected to MongoDB:', MONGODB_URI);

    // Remove legacy admin@gmail.com
    const deleted = await Admin.deleteMany({ email: 'admin@gmail.com' });
    console.log('Removed legacy admin@gmail.com:', deleted.deletedCount);

    // Find or create ownerwinlive@gmail.com
    let owner = await Admin.findOne({ email: 'ownerwinlive@gmail.com' });
    if (owner) {
      owner.password = 'mdraj143';
      owner.name = 'Owner WinLive';
      owner.role = 'superadmin';
      owner.roleTitle = 'Chief Executive & System Owner';
      owner.status = 'active';
      await owner.save();
      console.log('Updated existing ownerwinlive@gmail.com with password mdraj143');
    } else {
      owner = new Admin({
        name: 'Owner WinLive',
        email: 'ownerwinlive@gmail.com',
        password: 'mdraj143',
        phone: '+880 1712-345678',
        role: 'superadmin',
        roleTitle: 'Chief Executive & System Owner',
        bio: 'Platform Owner & Super Administrator at WinLive.',
        permissions: ['all', 'users_manage', 'hosts_manage', 'finance_manage', 'settings_manage', 'moderation_manage'],
        status: 'active',
      });
      await owner.save();
      console.log('Created new superadmin ownerwinlive@gmail.com with password mdraj143');
    }

    const allAdmins = await Admin.find({});
    console.log('Current Admins in DB:');
    allAdmins.forEach((a) => {
      console.log(`- ID: ${a._id}, Email: ${a.email}, Name: ${a.name}, Role: ${a.role}, Status: ${a.status}`);
    });

    await mongoose.disconnect();
    console.log('Done!');
  } catch (error) {
    console.error('Error seeding owner admin:', error);
    process.exit(1);
  }
}

seedOwner();

