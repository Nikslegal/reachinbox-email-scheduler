import session from "express-session";
import { redisConnection } from "./redis";

const prefix = "reachinbox:session:";
const ttlSeconds = 24 * 60 * 60;

/** Express-session store backed by the same persistent Redis service as BullMQ. */
export class RedisSessionStore extends session.Store {
  get(sid: string, callback: (err: unknown, session?: session.SessionData | null) => void) {
    redisConnection.get(prefix + sid)
      .then((value) => callback(null, value ? JSON.parse(value) as session.SessionData : null))
      .catch((error) => callback(error));
  }
  set(sid: string, value: session.SessionData, callback?: (err?: unknown) => void) {
    redisConnection.set(prefix + sid, JSON.stringify(value), "EX", ttlSeconds)
      .then(() => callback?.())
      .catch((error) => callback?.(error));
  }
  destroy(sid: string, callback?: (err?: unknown) => void) {
    redisConnection.del(prefix + sid)
      .then(() => callback?.())
      .catch((error) => callback?.(error));
  }
  touch(sid: string, value: session.SessionData, callback?: (err?: unknown) => void) {
    this.set(sid, value, callback);
  }
}
