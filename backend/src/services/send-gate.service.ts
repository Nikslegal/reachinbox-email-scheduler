import { redisConnection } from "../config/redis";

// Atomic sender-wide hourly cap + minimum interval. Shared by every worker instance.
const RESERVE_SCRIPT = `
local now = tonumber(ARGV[1])
local limit = tonumber(ARGV[2])
local minDelay = tonumber(ARGV[3])
local hourTtl = tonumber(ARGV[4])
local count = tonumber(redis.call('GET', KEYS[1]) or '0')
if count >= limit then return {0, hourTtl * 1000, 1} end
local nextAllowed = tonumber(redis.call('GET', KEYS[2]) or '0')
if now < nextAllowed then return {0, nextAllowed - now, 0} end
redis.call('INCR', KEYS[1])
redis.call('EXPIRE', KEYS[1], hourTtl)
redis.call('SET', KEYS[2], now + minDelay, 'PX', minDelay + 60000)
return {1, 0, 0}
`;

export async function reserveSendSlot(senderId: string, hourlyLimit: number, minDelaySeconds: number) {
  const now = Date.now();
  const bucket = Math.floor(now / 3_600_000);
  const secondsToNextHour = Math.max(1, Math.ceil(((bucket + 1) * 3_600_000 - now) / 1000));
  const result = await redisConnection.eval(
    RESERVE_SCRIPT,
    2,
    `reachinbox:sender:${senderId}:hour:${bucket}`,
    `reachinbox:sender:${senderId}:next-send`,
    now,
    hourlyLimit,
    Math.max(1, minDelaySeconds) * 1000,
    secondsToNextHour,
  ) as [number, number, number];
  return { allowed: Number(result[0]) === 1, waitMs: Math.max(1000, Number(result[1]) || 1000), limitedByHourlyCap: Number(result[2]) === 1 };
}
