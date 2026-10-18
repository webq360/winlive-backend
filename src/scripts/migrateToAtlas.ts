import mongoose from 'mongoose';
import dns from 'dns';

// Fix for Node.js querySrv ECONNREFUSED on Windows local DNS
dns.setServers(['8.8.8.8', '1.1.1.1']);

const LOCAL_URI = 'mongodb://localhost:27017/winlive';
const ATLAS_URI = 'mongodb+srv://fakhrulislammaruf360_db_user:BRF5MFpLzTewrHZY@ams.sntx5zp.mongodb.net/winlive?appName=ams';

async function migrate() {
  console.log('🚀 Starting MongoDB Migration from Local to Atlas...');
  console.log(`📍 Local Source: ${LOCAL_URI}`);
  console.log(`🌐 Atlas Destination: ${ATLAS_URI.replace(/:([^@]+)@/, ':****@')}\n`);

  // Create two separate connections
  const localConn = await mongoose.createConnection(LOCAL_URI).asPromise();
  console.log('✅ Connected to Local MongoDB');

  const atlasConn = await mongoose.createConnection(ATLAS_URI).asPromise();
  console.log('✅ Connected to MongoDB Atlas\n');

  try {
    const collections = await localConn.db.listCollections().toArray();
    console.log(`📦 Found ${collections.length} collection(s) in local database:\n`);

    let totalDocsMigrated = 0;

    for (const collInfo of collections) {
      const collName = collInfo.name;
      if (collName.startsWith('system.')) continue;

      const localColl = localConn.db.collection(collName);
      const atlasColl = atlasConn.db.collection(collName);

      const count = await localColl.countDocuments();
      console.log(`➡️ Migrating collection: [${collName}] (${count} documents)...`);

      if (count === 0) {
        console.log(`   ⏭️ [${collName}] is empty, skipping document transfer.\n`);
        continue;
      }

      // Fetch all documents from local
      const docs = await localColl.find({}).toArray();

      // Clear existing docs in Atlas for this collection to avoid duplicates
      await atlasColl.deleteMany({});

      // Insert in chunks of 500
      const CHUNK_SIZE = 500;
      for (let i = 0; i < docs.length; i += CHUNK_SIZE) {
        const chunk = docs.slice(i, i + CHUNK_SIZE);
        await atlasColl.insertMany(chunk);
      }

      totalDocsMigrated += docs.length;

      // Migrate indexes
      try {
        const indexes = await localColl.indexes();
        for (const idx of indexes) {
          if (idx.name === '_id_') continue;
          const { key, name, unique, sparse, expireAfterSeconds } = idx as any;
          const options: any = { name };
          if (unique !== undefined) options.unique = unique;
          if (sparse !== undefined) options.sparse = sparse;
          if (expireAfterSeconds !== undefined) options.expireAfterSeconds = expireAfterSeconds;

          await atlasColl.createIndex(key, options).catch((err) => {
            console.warn(`   ⚠️ Warning creating index ${name} on [${collName}]:`, err.message);
          });
        }
      } catch (idxErr: any) {
        console.warn(`   ⚠️ Could not copy indexes for [${collName}]:`, idxErr.message);
      }

      console.log(`   ✅ [${collName}] Successfully migrated ${docs.length} documents.\n`);
    }

    console.log('═════════════════════════════════════════════════════');
    console.log(`🎉 Migration Completed Successfully!`);
    console.log(`📊 Total Documents Migrated: ${totalDocsMigrated}`);
    console.log('═════════════════════════════════════════════════════');
  } catch (error) {
    console.error('❌ Migration failed with error:', error);
    process.exit(1);
  } finally {
    await localConn.close();
    await atlasConn.close();
    console.log('🔒 Database connections closed.');
  }
}

migrate();
