import mongoose from 'mongoose';
import dns from 'node:dns';
import { config } from './config.js';

if (config.dnsServers.length > 0) {
  dns.setServers(config.dnsServers);
}

let bucket = null;
let memoryServer = null;

function redactCredentials(value) {
  return String(value).replace(/\/\/([^:@/]+):([^@/]+)@/g, '//$1:***@');
}

async function connect(uri) {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: config.mongoTimeoutMs });
}

export async function connectDB() {
  try {
    await connect(config.mongoUri);
    console.log(`[db] connected to ${mongoose.connection.name}`);
  } catch (error) {
    const safeUri = redactCredentials(config.mongoUri);
    if (!config.useMemoryDb) {
      throw new Error(
        `Could not connect to MongoDB at "${safeUri}". ` +
          'Is MongoDB running? Start it, point MONGO_URI at another instance, ' +
          'or set USE_MEMORY_DB=true to use a throwaway in-memory database for development. ' +
          `Original error: ${redactCredentials(error.message)}`
      );
    }

    console.warn(`[db] could not reach "${safeUri}" (${redactCredentials(error.message)})`);
    console.warn('[db] USE_MEMORY_DB=true, starting a temporary in-memory MongoDB...');

    process.env.MONGOMS_VERSION ||= config.memoryDbVersion;
    const { MongoMemoryServer } = await import('mongodb-memory-server');
    memoryServer = await MongoMemoryServer.create();
    await connect(memoryServer.getUri('image_uploads'));
    console.warn('[db] using in-memory MongoDB. Data disappears when the server stops.');
  }

  bucket = new mongoose.mongo.GridFSBucket(mongoose.connection.db, {
    bucketName: 'images',
  });
  return bucket;
}

export function getBucket() {
  if (!bucket) {
    throw new Error('Database is not connected yet');
  }
  return bucket;
}

export async function stopDB() {
  try {
    await mongoose.disconnect();
  } finally {
    if (memoryServer) {
      await memoryServer.stop();
      memoryServer = null;
    }
  }
}
