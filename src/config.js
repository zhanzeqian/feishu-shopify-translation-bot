import { existsSync, readFileSync } from "fs";
import { resolve } from "path";

loadDotEnv();

export const config = {
  port: Number(process.env.PORT || 8787),
  shopify: {
    shop: normalizeShop(process.env.SHOPIFY_SHOP),
    token: process.env.SHOPIFY_ADMIN_TOKEN || "",
    apiVersion: process.env.SHOPIFY_API_VERSION || "2026-04"
  },
  feishu: {
    appId: process.env.FEISHU_APP_ID || "",
    appSecret: process.env.FEISHU_APP_SECRET || "",
    eventVerifyToken: process.env.FEISHU_EVENT_VERIFY_TOKEN || "",
    bitableAppToken: process.env.FEISHU_BITABLE_APP_TOKEN || "",
    bitableWikiToken: process.env.FEISHU_BITABLE_WIKI_TOKEN || "",
    bitableTableId: process.env.FEISHU_BITABLE_TABLE_ID || "",
    autoCreateFields: process.env.FEISHU_AUTO_CREATE_FIELDS === "true"
  },
  homepage: {
    types: parseList(process.env.HOMEPAGE_METAOBJECT_TYPES || "home_page_v6_content,home_page_v6_content_2,home_page_v6_content_3"),
    handle: process.env.HOMEPAGE_METAOBJECT_HANDLE || "homepage"
  },
  defaultLocales: parseList(process.env.DEFAULT_LOCALES || "fr,de,es")
};

function normalizeShop(shop) {
  return String(shop || "")
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "")
    .trim();
}

export function parseList(value) {
  return String(value || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

export function assertConfig() {
  const missing = [];

  if (!config.shopify.shop) missing.push("SHOPIFY_SHOP");
  if (!config.shopify.token) missing.push("SHOPIFY_ADMIN_TOKEN");
  if (!config.feishu.appId) missing.push("FEISHU_APP_ID");
  if (!config.feishu.appSecret) missing.push("FEISHU_APP_SECRET");
  if (!config.feishu.bitableAppToken && !config.feishu.bitableWikiToken) {
    missing.push("FEISHU_BITABLE_APP_TOKEN or FEISHU_BITABLE_WIKI_TOKEN");
  }
  if (!config.feishu.bitableTableId) missing.push("FEISHU_BITABLE_TABLE_ID");

  if (missing.length) {
    throw new Error(`Missing required environment variables: ${missing.join(", ")}`);
  }
}

function loadDotEnv() {
  const envPath = resolve(process.cwd(), ".env");

  if (!existsSync(envPath)) {
    return;
  }

  const text = readFileSync(envPath, "utf8");

  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();

    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }

    const index = trimmed.indexOf("=");

    if (index === -1) {
      continue;
    }

    const key = trimmed.slice(0, index).trim();
    let value = trimmed.slice(index + 1).trim();

    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }

    if (!process.env[key]) {
      process.env[key] = value;
    }
  }
}
