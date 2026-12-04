import assert from "node:assert/strict";
import test from "node:test";
import { assertProductionEnv, loadEnv } from "./env";

const productionBase = {
  NODE_ENV: "production",
  DATABASE_URL: "postgresql://aic:aic@127.0.0.1:5432/aicustomer",
  REDIS_URL: "redis://127.0.0.1:6379",
  JWT_SECRET: "access",
  JWT_REFRESH_SECRET: "refresh",
  APP_MASTER_KEY: "ab".repeat(32),
};

test("生产环境缺少数据库地址时拒绝启动", () => {
  const env = loadEnv({ ...productionBase, DATABASE_URL: "" });
  assert.throws(() => assertProductionEnv(env), /DATABASE_URL/);
  assert.throws(() => assertProductionEnv(env), /拒绝启动/);
});

test("开发环境可以先没有数据库地址，方便只跑类型检查", () => {
  const env = loadEnv({ NODE_ENV: "development" });
  assert.doesNotThrow(() => assertProductionEnv(env));
  assert.equal(env.databaseUrl, undefined);
});
