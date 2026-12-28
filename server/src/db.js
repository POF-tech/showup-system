const { MongoClient } = require('mongodb');
const config = require('./config');
const logger = require('./logger');

let client;
let database;
let connectionPromise;

function isDatabaseConnectionError(error) {
  return ['MongoServerSelectionError', 'MongoNetworkError', 'MongoParseError'].includes(error?.name);
}

async function getDb() {
  if (database) return database;
  if (connectionPromise) return connectionPromise;
  if (!config.mongoUri) throw new Error('MONGO_URI is not configured');

  connectionPromise = (async () => {
    const startedAt = Date.now();
    logger.info('database.connect.start', { database: config.mongoDb });
    const nextClient = new MongoClient(config.mongoUri, { serverSelectionTimeoutMS: 10000, connectTimeoutMS: 10000 });
    try {
      await nextClient.connect();
      const nextDatabase = nextClient.db(config.mongoDb);
      await Promise.all([
        nextDatabase.collection('users').createIndex({ email: 1 }, { unique: true }),
        nextDatabase.collection('calendars').createIndex({ userId: 1, createdAt: -1 }),
        nextDatabase.collection('invitations').createIndex({ tokenHash: 1 }, { unique: true }),
        nextDatabase.collection('invitations').createIndex({ email: 1, status: 1 }),
        nextDatabase.collection('entitlements').createIndex({ userId: 1, type: 1 }, { unique: true }),
        nextDatabase.collection('password_resets').createIndex({ tokenHash: 1 }, { unique: true }),
        nextDatabase.collection('password_resets').createIndex({ userId: 1, createdAt: -1 }),
        // Reset records are only needed briefly (expiry and hourly rate limiting); remove them after a week.
        nextDatabase.collection('password_resets').createIndex({ createdAt: 1 }, { expireAfterSeconds: 7 * 24 * 60 * 60 }),
        nextDatabase.collection('rate_limits').createIndex({ key: 1, createdAt: -1 }),
        nextDatabase.collection('rate_limits').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
        nextDatabase.collection('lead_magnets').createIndex({ userId: 1, createdAt: -1 }),
        nextDatabase.collection('research').createIndex({ userId: 1, createdAt: -1 }),
        nextDatabase.collection('research_cache').createIndex({ key: 1 }, { unique: true }),
        nextDatabase.collection('research_cache').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 })
      ]);
      client = nextClient;
      database = nextDatabase;
      logger.info('database.connect.success', { database: config.mongoDb, durationMs: Date.now() - startedAt });
      return database;
    } catch (error) {
      await nextClient.close().catch(() => {});
      logger.error('database.connect.failure', { database: config.mongoDb, durationMs: Date.now() - startedAt, err: error });
      throw error;
    } finally {
      connectionPromise = undefined;
    }
  })();

  return connectionPromise;
}

async function closeDb() {
  if (client) await client.close();
  client = undefined;
  database = undefined;
  connectionPromise = undefined;
  logger.info('database.connection.closed');
}

module.exports = { getDb, closeDb, isDatabaseConnectionError };
