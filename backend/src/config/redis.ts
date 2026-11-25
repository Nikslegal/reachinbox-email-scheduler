import IORedis from "ioredis";
import { env } from "./env";

export const redisConnection = env.REDIS_URL
  ? new IORedis(env.REDIS_URL, { maxRetriesPerRequest: null })
  : new IORedis({ host: "localhost", port: 6379, maxRetriesPerRequest: null });

redisConnection.on("connect", () => console.log("Redis connected successfully"));
redisConnection.on("error", (error) => console.error("Redis connection error:", error));
