import { MongoClient, type Db } from "mongodb";

export interface MongoRuntimeConfig {
  mongodbUri?: string;
  mongodbDatabase?: string;
}

/**
 * Connection settings for serverless hosting (Vercel):
 * - serverSelectionTimeoutMS: give up after 8 s when the database cannot be
 *   reached, so the API answers with its "temporarily unavailable" message
 *   instead of the request timing out on the host (the driver default is 30 s).
 * - maxPoolSize: each server instance keeps at most 10 connections. Vercel
 *   runs many instances at once, and the driver default of 100 each could use
 *   up the database's connection limit.
 */
export const MONGO_CLIENT_OPTIONS = Object.freeze({
  serverSelectionTimeoutMS: 8_000,
  maxPoolSize: 10,
});

let client: MongoClient | undefined;
let connection: Promise<Db> | undefined;
let connectionUri: string | undefined;
let databaseName: string | undefined;

export async function connectMongo({
  mongodbUri,
  mongodbDatabase,
}: MongoRuntimeConfig): Promise<Db> {
  if (!mongodbUri || !mongodbDatabase) {
    throw new Error("MongoDB configuration is missing.");
  }

  if (connection !== undefined) {
    if (mongodbUri !== connectionUri || mongodbDatabase !== databaseName) {
      throw new Error("MongoDB configuration changed after connecting.");
    }
    return connection;
  }

  connectionUri = mongodbUri;
  databaseName = mongodbDatabase;
  const mongoClient = new MongoClient(mongodbUri, { ...MONGO_CLIENT_OPTIONS });
  client = mongoClient;
  connection = (async () => {
    try {
      await mongoClient.connect();
      const db = mongoClient.db(mongodbDatabase);
      await Promise.all([
        db.collection("users").createIndex(
          { email: 1 },
          { unique: true },
          undefined,
        ),
        db.collection("users").createIndex(
          { phoneNumber: 1 },
          { unique: true },
          undefined,
        ),
        db.collection("users").createIndex(
          { resetTokenHash: 1 },
          { unique: true, sparse: true },
          undefined,
        ),
        db.collection("sessions").createIndex(
          { tokenHash: 1 },
          { unique: true },
          undefined,
        ),
        db.collection("sessions").createIndex(
          { userId: 1 },
          undefined,
          undefined,
        ),
        db.collection("sessions").createIndex(
          { expiresAt: 1 },
          { expireAfterSeconds: 0 },
          undefined,
        ),
      ]);
      return db;
    } catch (error) {
      await mongoClient.close();
      client = undefined;
      connection = undefined;
      connectionUri = undefined;
      databaseName = undefined;
      throw error;
    }
  })();

  return connection;
}

export async function getMongoDatabase(
  config: MongoRuntimeConfig,
): Promise<Db> {
  return connectMongo(config);
}

export async function getMongoClient(
  config: MongoRuntimeConfig,
): Promise<MongoClient> {
  await connectMongo(config);
  if (!client) {
    throw new Error("MongoDB client is unavailable after connecting.");
  }
  return client;
}

export async function pingMongo(config: MongoRuntimeConfig): Promise<void> {
  const db = await getMongoDatabase(config);
  await db.command({ ping: 1 });
}

export async function closeMongo(): Promise<void> {
  if (client) {
    await client.close();
  }
  client = undefined;
  connection = undefined;
  connectionUri = undefined;
  databaseName = undefined;
}
