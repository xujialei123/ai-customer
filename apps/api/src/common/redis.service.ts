import { Inject, Injectable, OnModuleDestroy } from "@nestjs/common";
import Redis from "ioredis";
import { AppEnv } from "../config/env";

@Injectable()
export class RedisService implements OnModuleDestroy {
  private subscriber: Redis | null = null;

  constructor(@Inject(AppEnv) private readonly env: AppEnv) {}

  /**
   * 每次检查单独连接并立刻关掉。
   * 不把地址写进返回值，也不在失败日志里打印连接串。
   */
  async ping(): Promise<"ok" | "down" | "skipped"> {
    if (!this.env.redisUrl) return "skipped";
    const client = this.client();
    try {
      await client.connect();
      const reply = await client.ping();
      return reply === "PONG" ? "ok" : "down";
    } catch {
      return "down";
    } finally {
      client.disconnect();
    }
  }

  /** 发布规则刷新。没配 Redis 时只影响本进程缓存。 */
  async publish(channel: string, message: string): Promise<void> {
    if (!this.env.redisUrl) return;
    const client = this.client();
    try {
      await client.connect();
      await client.publish(channel, message);
    } catch {
      // 刷新失败不挡发布事务。下次进程启动会重新读库。
    } finally {
      client.disconnect();
    }
  }

  /** 订阅频道。同一进程只保留一条订阅连接。 */
  async subscribe(channel: string, onMessage: (message: string) => void): Promise<void> {
    if (!this.env.redisUrl) return;
    if (!this.subscriber) {
      this.subscriber = new Redis(this.env.redisUrl, {
        lazyConnect: true,
        maxRetriesPerRequest: null,
        enableOfflineQueue: false,
      });
      await this.subscriber.connect();
    }
    await this.subscriber.subscribe(channel);
    this.subscriber.on("message", (topic, message) => {
      if (topic === channel) onMessage(message);
    });
  }

  async unsubscribe(channel: string): Promise<void> {
    if (!this.subscriber) return;
    try {
      await this.subscriber.unsubscribe(channel);
    } catch {
      // 关掉进程时忽略
    }
  }

  /** 短票据一类的键值。没配 Redis 时返回 null，调用方应拒绝发票据。 */
  async setex(key: string, seconds: number, value: string): Promise<boolean> {
    if (!this.env.redisUrl) return false;
    const client = this.client();
    try {
      await client.connect();
      await client.setex(key, seconds, value);
      return true;
    } catch {
      return false;
    } finally {
      client.disconnect();
    }
  }

  async getdel(key: string): Promise<string | null> {
    if (!this.env.redisUrl) return null;
    const client = this.client();
    try {
      await client.connect();
      const value = await client.get(key);
      if (value) await client.del(key);
      return value;
    } catch {
      return null;
    } finally {
      client.disconnect();
    }
  }

  async onModuleDestroy() {
    if (!this.subscriber) return;
    try {
      this.subscriber.disconnect();
    } catch {
      // ignore
    }
    this.subscriber = null;
  }

  private client() {
    return new Redis(this.env.redisUrl!, {
      lazyConnect: true,
      connectTimeout: 1000,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
    });
  }
}
