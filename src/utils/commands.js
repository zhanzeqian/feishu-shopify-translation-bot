import { config, parseList } from "../config.js";

export function parseCommand(text) {
  const normalized = String(text || "").trim();
  const parts = normalized.split(/\s+/).filter(Boolean);
  const command = parts[0] || "";

  if (["/export", "导出翻译", "导出"].includes(command)) {
    const locales = parseList(parts[1] || "");
    return {
      action: "export",
      locales: locales.length ? locales : config.defaultLocales
    };
  }

  if (["/import", "导入翻译", "导入"].includes(command)) {
    const locales = parseList(parts[1] || "");
    return {
      action: "import",
      locales: locales.length ? locales : config.defaultLocales,
      dryRun: parts.includes("--dry-run")
    };
  }

  if (["/check", "检查翻译", "检查"].includes(command)) {
    const locales = parseList(parts[2] || "");
    return {
      action: "check",
      field: parts[1] || "",
      locales: locales.length ? locales : ["es"]
    };
  }

  if (["/help", "帮助"].includes(command)) {
    return { action: "help" };
  }

  return { action: "unknown" };
}

export function helpText() {
  return [
    "首页翻译机器人命令：",
    "/export fr,de,es - 从 Shopify 导出源文案和已有翻译到多维表格",
    "/import es - 从多维表格导入指定语言到 Shopify",
    "/import fr,de,es --dry-run - 只预览导入数量，不写入",
    "/check home_banner_slide_1_subtitle es - 检查某个字段的翻译状态"
  ].join("\n");
}
