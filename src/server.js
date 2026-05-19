import http from "http";
import { config, assertConfig, parseList } from "./config.js";
import { ShopifyService } from "./services/shopify.js";
import { HomepageTranslationsService } from "./services/homepageTranslations.js";
import { FeishuService } from "./services/feishu.js";
import { getQuery, readJson, sendJson } from "./utils/http.js";
import { helpText, parseCommand } from "./utils/commands.js";

const shopify = new ShopifyService();
const homepageTranslations = new HomepageTranslationsService(shopify);
const feishu = new FeishuService();

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");

    if (req.method === "GET" && url.pathname === "/health") {
      sendJson(res, 200, { ok: true });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/export") {
      assertConfig();
      const body = await readJson(req);
      const result = await exportToBitable(body.locales || config.defaultLocales);
      sendJson(res, 200, { ok: true, result });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/import") {
      assertConfig();
      const body = await readJson(req);
      const result = await importFromBitable(body.locales || config.defaultLocales, {
        dryRun: Boolean(body.dryRun)
      });
      sendJson(res, 200, { ok: true, result });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/check") {
      assertConfig();
      const query = getQuery(req.url);
      const field = query.field;
      const locales = parseList(query.locales || "es");

      if (!field) {
        sendJson(res, 400, { ok: false, error: "Missing field query parameter." });
        return;
      }

      const result = await homepageTranslations.checkField(field, locales);
      sendJson(res, 200, { ok: true, result });
      return;
    }

    if (req.method === "POST" && url.pathname === "/feishu/events") {
      assertConfig();
      const body = await readJson(req);
      await handleFeishuEvent(body);
      sendJson(res, 200, { challenge: body.challenge, ok: true });
      return;
    }

    sendJson(res, 404, { ok: false, error: "Not found" });
  } catch (error) {
    console.error(error);
    sendJson(res, 500, { ok: false, error: error.message || String(error) });
  }
});

server.listen(config.port, () => {
  console.log(`Feishu Shopify translation bot listening on :${config.port}`);
});

async function exportToBitable(locales) {
  const rows = await homepageTranslations.exportRows(locales);
  const result = await feishu.upsertBitableRows(rows);

  return {
    locales,
    rows: rows.length,
    ...result
  };
}

async function importFromBitable(locales, options = {}) {
  const rows = await feishu.readBitableRows();
  return homepageTranslations.importRows(rows, locales, options);
}

async function handleFeishuEvent(body) {
  if (body.challenge) {
    return;
  }

  if (config.feishu.eventVerifyToken && body.token && body.token !== config.feishu.eventVerifyToken) {
    throw new Error("Invalid Feishu event verification token.");
  }

  const event = body.event || {};
  const chatId = event.message?.chat_id || event.message?.chat_id || event.chat_id;
  const text = extractMessageText(event.message);
  const command = parseCommand(text);

  if (command.action === "unknown") {
    if (chatId) await feishu.sendTextToChat(chatId, helpText());
    return;
  }

  if (command.action === "help") {
    if (chatId) await feishu.sendTextToChat(chatId, helpText());
    return;
  }

  if (command.action === "export") {
    const result = await exportToBitable(command.locales.length ? command.locales : config.defaultLocales);
    if (chatId) {
      await feishu.sendTextToChat(chatId, `导出完成：${result.rows} 行，新增 ${result.created} 行，更新 ${result.updated} 行。`);
    }
    return;
  }

  if (command.action === "import") {
    const result = await importFromBitable(command.locales.length ? command.locales : config.defaultLocales, {
      dryRun: command.dryRun
    });
    if (chatId) {
      await feishu.sendTextToChat(
        chatId,
        command.dryRun
          ? `Dry run 完成：计划导入 ${result.translationsPlanned} 条翻译。`
          : `导入完成：导入 ${result.translationsImported}/${result.translationsPlanned} 条翻译。`
      );
    }
    return;
  }

  if (command.action === "check") {
    if (!command.field) {
      if (chatId) await feishu.sendTextToChat(chatId, "请提供字段 key，例如：/check home_banner_slide_1_subtitle es");
      return;
    }

    const result = await homepageTranslations.checkField(command.field, command.locales);
    const lines = [
      `字段：${result.field_key}`,
      `资源：${result.metaobject_type}/${result.handle}`,
      `源文案：${result.source.value}`
    ];

    for (const locale of command.locales) {
      const translation = result.translations[locale];
      lines.push(`${locale}：${translation ? translation.value : "NOT REGISTERED"}`);
    }

    if (chatId) await feishu.sendTextToChat(chatId, lines.join("\n"));
  }
}

function extractMessageText(message) {
  if (!message) return "";

  if (message.message_type !== "text") {
    return "";
  }

  try {
    const content = JSON.parse(message.content || "{}");
    return content.text || "";
  } catch {
    return "";
  }
}
