import { config } from "../config.js";

export class FeishuService {
  constructor(options = config.feishu) {
    this.appId = options.appId;
    this.appSecret = options.appSecret;
    this.bitableAppToken = options.bitableAppToken;
    this.bitableWikiToken = options.bitableWikiToken;
    this.bitableTableId = options.bitableTableId;
    this.autoCreateFields = Boolean(options.autoCreateFields);
    this.cachedToken = null;
    this.cachedTokenExpiresAt = 0;
    this.resolvedBitableAppToken = null;
  }

  async request(path, options = {}) {
    const token = await this.getTenantAccessToken();
    const response = await fetch(`https://open.feishu.cn/open-apis${path}`, {
      ...options,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        Authorization: `Bearer ${token}`,
        ...(options.headers || {})
      }
    });

    const text = await response.text();
    let json;

    try {
      json = JSON.parse(text);
    } catch {
      throw new Error(`Feishu returned non-JSON response (${response.status}): ${text}`);
    }

    if (!response.ok || json.code !== 0) {
      const error = new Error(`Feishu API error ${response.status}: ${JSON.stringify(json, null, 2)}`);
      error.feishuStatus = response.status;
      error.feishuCode = json.code;
      error.feishuResponse = json;
      throw error;
    }

    return json.data;
  }

  async getTenantAccessToken() {
    const now = Date.now();

    if (this.cachedToken && now < this.cachedTokenExpiresAt) {
      return this.cachedToken;
    }

    const response = await fetch("https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal", {
      method: "POST",
      headers: {
        "Content-Type": "application/json; charset=utf-8"
      },
      body: JSON.stringify({
        app_id: this.appId,
        app_secret: this.appSecret
      })
    });

    const json = await response.json();

    if (!response.ok || json.code !== 0) {
      throw new Error(`Failed to get Feishu tenant access token: ${JSON.stringify(json, null, 2)}`);
    }

    this.cachedToken = json.tenant_access_token;
    this.cachedTokenExpiresAt = now + Math.max(60, Number(json.expire || 7200) - 300) * 1000;
    return this.cachedToken;
  }

  async listBitableRecords() {
    const records = [];
    let pageToken = "";
    const appToken = await this.getBitableAppToken();

    do {
      const params = new URLSearchParams({ page_size: "500" });
      if (pageToken) params.set("page_token", pageToken);

      const data = await this.request(
        `/bitable/v1/apps/${appToken}/tables/${this.bitableTableId}/records?${params.toString()}`
      );

      records.push(...(data.items || []));
      pageToken = data.page_token || "";
    } while (pageToken);

    return records;
  }

  async listBitableFields() {
    const fields = [];
    let pageToken = "";
    const appToken = await this.getBitableAppToken();

    do {
      const params = new URLSearchParams({ page_size: "100" });
      if (pageToken) params.set("page_token", pageToken);

      const data = await this.request(
        `/bitable/v1/apps/${appToken}/tables/${this.bitableTableId}/fields?${params.toString()}`
      );

      fields.push(...(data.items || []));
      pageToken = data.page_token || "";
    } while (pageToken);

    return fields;
  }

  async ensureBitableFields(fieldNames) {
    const appToken = await this.getBitableAppToken();
    const existing = new Set((await this.listBitableFields()).map((field) => field.field_name));
    const missing = fieldNames.filter((fieldName) => !existing.has(fieldName));

    for (const fieldName of missing) {
      try {
        await this.request(`/bitable/v1/apps/${appToken}/tables/${this.bitableTableId}/fields`, {
          method: "POST",
          body: JSON.stringify({
            field_name: fieldName,
            type: 1
          })
        });
      } catch (error) {
        throw addBitableSchemaHint(error, fieldName);
      }
    }
  }

  async upsertBitableRows(rows) {
    if (this.autoCreateFields) {
      await this.ensureBitableFields(getRowFieldNames(rows));
    }

    const existing = await this.listBitableRecords();
    const existingByKey = new Map();
    const appToken = await this.getBitableAppToken();

    for (const record of existing) {
      const key = record.fields && record.fields.field_key;
      if (key) existingByKey.set(key, record.record_id);
    }

    const creates = [];
    const updates = [];

    for (const row of rows) {
      const recordId = existingByKey.get(row.field_key);

      if (recordId) {
        updates.push({ record_id: recordId, fields: row });
      } else {
        creates.push({ fields: row });
      }
    }

    for (const group of chunk(creates, 500)) {
      if (!group.length) continue;
      try {
        await this.request(
          `/bitable/v1/apps/${appToken}/tables/${this.bitableTableId}/records/batch_create`,
          {
            method: "POST",
            body: JSON.stringify({ records: group })
          }
        );
      } catch (error) {
        throw addBitableWriteHint(error, "create records");
      }
    }

    for (const group of chunk(updates, 500)) {
      if (!group.length) continue;
      try {
        await this.request(
          `/bitable/v1/apps/${appToken}/tables/${this.bitableTableId}/records/batch_update`,
          {
            method: "POST",
            body: JSON.stringify({ records: group })
          }
        );
      } catch (error) {
        throw addBitableWriteHint(error, "update records");
      }
    }

    return {
      created: creates.length,
      updated: updates.length
    };
  }

  async readBitableRows() {
    const records = await this.listBitableRecords();

    return records.map((record) => ({
      record_id: record.record_id,
      ...(record.fields || {})
    }));
  }

  async sendTextToChat(chatId, text) {
    if (!chatId) return null;

    return this.request("/im/v1/messages?receive_id_type=chat_id", {
      method: "POST",
      body: JSON.stringify({
        receive_id: chatId,
        msg_type: "text",
        content: JSON.stringify({ text })
      })
    });
  }

  async getBitableAppToken() {
    if (!this.bitableWikiToken) {
      return this.bitableAppToken;
    }

    if (this.resolvedBitableAppToken) {
      return this.resolvedBitableAppToken;
    }

    const params = new URLSearchParams({ token: this.bitableWikiToken });
    const data = await this.request(`/wiki/v2/spaces/get_node?${params.toString()}`);
    const node = data.node || {};

    if (node.obj_type !== "bitable") {
      throw new Error(
        `Feishu wiki token resolved to ${node.obj_type || "unknown"} instead of bitable. Check FEISHU_BITABLE_WIKI_TOKEN.`
      );
    }

    if (!node.obj_token) {
      throw new Error("Feishu wiki node response did not include obj_token.");
    }

    this.resolvedBitableAppToken = node.obj_token;
    return this.resolvedBitableAppToken;
  }
}

function chunk(items, size) {
  const chunks = [];

  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }

  return chunks;
}

function getRowFieldNames(rows) {
  const names = new Set();

  for (const row of rows) {
    for (const key of Object.keys(row)) {
      names.add(key);
    }
  }

  return [...names];
}

function addBitableWriteHint(error, action) {
  if (error.feishuCode === 1254045) {
    return addBitableSchemaHint(error);
  }

  const message = error.message || String(error);
  error.message = [
    `Failed to ${action} in Feishu bitable.`,
    message,
    "Check that the Feishu app has bitable record write permissions, the app version is published, and the app is added to this bitable/wiki document with edit access."
  ].join(" ");
  return error;
}

function addBitableSchemaHint(error, fieldName) {
  const message = error.message || String(error);
  const fieldHint = fieldName ? ` Missing field: ${fieldName}.` : "";
  error.message = [
    "Feishu bitable schema is missing a required field.",
    message,
    `${fieldHint}Make sure the table allows field creation and contains the required translation columns.`
  ].join(" ");
  return error;
}
