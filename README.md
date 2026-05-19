# 飞书 Shopify 首页翻译机器人

这个服务用于让运营同学在飞书里管理 Shopify 首页 metaobject 文案翻译。

它连接三块能力：

- Shopify Admin GraphQL Translation API
- 飞书机器人事件
- 飞书多维表格

## 功能说明

导出流程：

```text
飞书群发送 /export fr,de,es
  -> 后端读取 Shopify 首页 metaobject 源文案
  -> 后端读取 Shopify 已有翻译
  -> 后端把数据写入飞书多维表格
```

导入流程：

```text
运营在多维表格里编辑 fr_value / de_value / es_value
  -> 飞书群发送 /import es
  -> 后端读取多维表格
  -> 后端从 Shopify 获取最新 translation digest
  -> 后端调用 Shopify translationsRegister
```

检查流程：

```text
飞书群发送 /check home_banner_slide_1_subtitle es
  -> 后端查询该字段源文案和 es 翻译
  -> 机器人返回检查结果
```

## 环境变量

复制 `.env.example` 为 `.env`，或在部署平台里配置同名环境变量：

```bash
PORT=8787

# Shopify Admin API
SHOPIFY_SHOP=blinktechus.myshopify.com
SHOPIFY_ADMIN_TOKEN=shpat_xxx
SHOPIFY_API_VERSION=2026-04

# 飞书应用
FEISHU_APP_ID=cli_xxx
FEISHU_APP_SECRET=xxx
FEISHU_EVENT_VERIFY_TOKEN=optional_event_verify_token

# 飞书多维表格
# 方式一：多维表格是直接的 base/bitable 文档链接
FEISHU_BITABLE_APP_TOKEN=bascn_xxx

# 方式二：多维表格在知识库/wiki 里，填 wiki 节点 token，服务会自动解析真实 obj_token
# FEISHU_BITABLE_WIKI_TOKEN=wikcn_xxx

FEISHU_BITABLE_TABLE_ID=tbl_xxx
FEISHU_AUTO_CREATE_FIELDS=false

# 首页 metaobject 配置
HOMEPAGE_METAOBJECT_TYPES=home_page_v6_content,home_page_v6_content_2,home_page_v6_content_3
HOMEPAGE_METAOBJECT_HANDLE=homepage

# 默认语言
DEFAULT_LOCALES=fr,de,es
```

## Shopify 权限

Shopify Admin API token 至少需要这些权限：

```text
read_metaobjects
read_translations
write_translations
```

不要把 Shopify Admin token 放到飞书消息、多维表格、前端页面或代码仓库里。

## 飞书权限

飞书应用需要具备：

```text
接收机器人消息事件
发送机器人消息
读取多维表格记录
写入多维表格记录
获取 tenant_access_token
```

开通权限后需要发布应用版本。应用还需要被添加到目标多维表格或知识库文档，并具备可编辑权限；如果只能读取记录但新增时报 `91403 Forbidden`，通常就是缺少文档编辑权限或写记录权限。

如果多维表格在知识库/wiki 中，并使用 `FEISHU_BITABLE_WIKI_TOKEN` 自动解析真实多维表格 token，还需要具备以下任一权限：

```text
查看知识空间节点信息
查看知识库
查看、编辑和管理知识库
```

飞书事件回调地址配置为：

```text
https://你的服务域名/feishu/events
```

## 多维表格字段

### 多维表格 token 配置

如果飞书链接形如 `/base/...`，通常可以直接把 base/bitable 的文档 token 填到：

```bash
FEISHU_BITABLE_APP_TOKEN=...
```

如果飞书链接形如 `/wiki/...`，链接里的 token 是知识库节点 token，不是多维表格 app token。此时填：

```bash
FEISHU_BITABLE_WIKI_TOKEN=...
```

服务会在读写记录前调用 `GET /open-apis/wiki/v2/spaces/get_node?token=...`，确认节点类型是 `bitable`，并使用返回的 `data.node.obj_token` 作为真实 `FEISHU_BITABLE_APP_TOKEN`。

默认需要提前在飞书多维表格里创建这些字段，建议全部用文本字段：

```text
metaobject_type
handle
resource_id
field_key
field_name
source_locale
source_value
fr_value
fr_outdated
fr_updated_at
de_value
de_outdated
de_updated_at
es_value
es_outdated
es_updated_at
```

如果希望服务自动创建缺失字段，可以设置：

```bash
FEISHU_AUTO_CREATE_FIELDS=true
```

自动建字段需要应用额外具备字段读取和字段创建权限。如果字段接口报 `check app tenant fail` 或类似飞书内部错误，保持 `FEISHU_AUTO_CREATE_FIELDS=false`，手动创建字段即可。

运营同学只需要编辑：

```text
fr_value
de_value
es_value
```

其他字段由服务写入或用于定位 Shopify 翻译资源，不建议手动改。

服务会通过 `field_key` 判断一行是否已存在：

- 已存在：更新该行
- 不存在：新增该行

## 本地运行

这个项目只使用 Node.js 内置能力，没有第三方依赖。

```bash
cd feishu-shopify-translation-bot
cp .env.example .env
# 编辑 .env 填入真实配置
node src/server.js
```

健康检查：

```bash
curl http://localhost:8787/health
```

## HTTP 接口

导出 Shopify 文案和翻译到飞书多维表格：

```bash
curl -X POST http://localhost:8787/api/export \
  -H "Content-Type: application/json" \
  -d '{"locales":["fr","de","es"]}'
```

从飞书多维表格导入翻译到 Shopify：

```bash
curl -X POST http://localhost:8787/api/import \
  -H "Content-Type: application/json" \
  -d '{"locales":["es"],"dryRun":false}'
```

只预演，不写入 Shopify：

```bash
curl -X POST http://localhost:8787/api/import \
  -H "Content-Type: application/json" \
  -d '{"locales":["es"],"dryRun":true}'
```

检查单个字段：

```bash
curl "http://localhost:8787/api/check?field=home_banner_slide_1_subtitle&locales=es"
```

## 飞书机器人命令

在飞书群里可以发送：

```text
/export fr,de,es
/import es
/import fr,de,es --dry-run
/check home_banner_slide_1_subtitle es
/help
```

也支持中文命令：

```text
导出 fr,de,es
导入 es
检查 home_banner_slide_1_subtitle es
帮助
```

命令说明：

- `/export fr,de,es`：从 Shopify 拉取源文案和已有翻译，写入多维表格
- `/import es`：读取多维表格里的 `es_value`，导入 Shopify
- `/import fr,de,es --dry-run`：只统计将导入多少翻译，不写 Shopify
- `/check home_banner_slide_1_subtitle es`：检查某个字段的指定语言翻译

## 部署建议

可以部署到：

- Railway
- Render
- Fly.io
- 公司内部 Node 服务器
- 云服务器 / ECS

部署后，把飞书事件回调地址设置为：

```text
https://你的服务域名/feishu/events
```

## 注意事项

1. 多维表格不能直接运行脚本，它只负责存放运营可编辑的数据。
2. 真正调用 Shopify API 和飞书 API 的是这个后端服务。
3. 导入时服务会实时向 Shopify 获取最新 digest，表格里不需要展示 digest。
4. 如果英文源文案改了，建议先重新 `/export`，再让运营检查翻译。
5. 如果某个语言在 Shopify 后台没有发布，即使翻译导入成功，前台也可能看不到。
6. 如果前台同时使用 Weglot 等第三方翻译工具，最终显示结果可能被第三方工具覆盖。
