# Misto · 奇点俱乐部

> **简体中文** | **English**
>
> 基于 [AstroIM](https://github.com/astro-im)（[`astroim-sdk`](https://github.com/astro-im/astroim-sdk)）的轻兴趣社群 Web 客户端。少爬楼，多同频，覆盖 **社群频道、干货沉淀、实时语音房、1 对 1 私聊**。
>
> A lightweight interest-community Web client built on [AstroIM](https://github.com/astro-im) ([`astroim-sdk`](https://github.com/astro-im/astroim-sdk)). Channels, long-form posts, live voice rooms, and 1:1 chat.

- **在线 Demo / Live demo**：[https://misto.astro.codepixel.top/](https://misto.astro.codepixel.top/)（桌面与手机浏览器可直接打开 / works in desktop and mobile browsers）
- **技术栈 / Stack**：Next.js 15 + React 19 + TypeScript + Tailwind CSS 4 + Jotai + `@astro/sdk` + TRTC

---

## 项目说明 / Overview

Misto 是面向兴趣社群与创作者社区的 Web 客户端，用来展示 **AstroIM SDK** 在社群实时通信与协作场景中的落地方式。

Misto is a Web client for interest groups and creator communities. It shows how the **AstroIM SDK** runs real-time community messaging and collaboration.

### 社群空间 / Communities

公开或私密。支持广场发现、关键词检索、公开社群的访客预览、邀请链接，以及入群审批。角色分为社群主、管理员、自定义角色和成员，可禁言、踢出、封禁、分配角色和转让群主。

Public or private. Includes discovery, search, guest preview of public communities, invite links, and join approval. Roles cover owner, admin, custom roles, and member, with mute, kick, ban, role assignment, and ownership transfer.

### 频道 / Channels

支持分组折叠、频道未读、实时推送、历史分页和本地缓存。消息侧支持图片先上屏与失败重发、引用、翻译、撤回、搜索，以及成员名片。

Grouped channels with unread counts, live delivery, paged history, and a local cache. Messages support optimistic image send and retry, replies, translation, recall, search, and member cards.

### 干货 / Posts

可视化 Markdown 编辑器支持排版、插图和预览。帖子可置顶、加精、锁评、审核后展示，并带评论。全站「我的收藏」集中管理长文，阅读页可跳回原帖。

A visual Markdown editor with formatting, images, and preview. Posts can be pinned, featured, locked, moderated, and commented on. Saved posts are collected in one place and link back to the original.

### 语音与通话 / Voice and calls

默认使用 TRTC，也可按后台通道切换 Agora 或 Zego。包含低延迟多人语音房（上麦、下麦、说话提示、麦克风切换、管理员闭麦）和 1 对 1 音视频通话。

RTC defaults to TRTC and can switch to Agora or Zego from the admin channel. Includes low-latency voice rooms (join, leave, speaking indicator, microphone switch, admin mute) and 1:1 audio/video calls.

### 私聊与联系人 / Direct messages and contacts

支持好友申请的接收、发出和撤回，在线状态实时推送，非好友私信的隐私控制，以及黑名单和举报。

Friend requests can be received, sent, and withdrawn. Presence is pushed live. Non-friend DMs follow a privacy control, with block and report.

### 通知与多端 / Notifications and clients

前台浮窗和浏览器桌面通知都可点进对应会话。内置 3 套提示音，并用 PWA 适配移动端。

In-app toasts and browser notifications open the related conversation. Three local sounds are included, and the PWA layout adapts to mobile.

---

## 在线 Demo 与凭证 / Demo and credentials

- **在线体验 / Live demo**：[https://misto.astro.codepixel.top/](https://misto.astro.codepixel.top/)
- 本地运行需要 AstroIM 凭证。项目通过 `@astro/sdk` 连接 AstroIM，启动前填写：
  - Local runs need AstroIM credentials. The app connects through `@astro/sdk`. Set:
  - `NEXT_PUBLIC_IM_APP_ID`
  - `NEXT_PUBLIC_IM_CLIENT_SECRET`
  - `NEXT_PUBLIC_IM_NAV_HTTP_URLS` / `NEXT_PUBLIC_IM_NAV_WS_URLS`

申请测试环境 AppID / Secret，或了解 AstroIM 接入，可扫码添加代码像素微信，备注 `Misto`。也可以在本仓库提 Issue。

For a test AppID / Secret, or for AstroIM integration questions, scan the WeChat code for 代码像素 and note `Misto`. Issues on this repository work as well.

<p align="left">
  <img src="./docs/wechat-contact.jpg" width="220" alt="代码像素微信二维码 / WeChat QR code" />
</p>

---

## 快速开始 / Quick start

### 环境 / Requirements

- **Node.js** `>= 20`（推荐 / recommended `v22`）
- **pnpm** `9.12.2`（推荐 / recommended：`corepack pnpm`）

### 1. 安装依赖 / Install

```bash
corepack pnpm install
```

### 2. 配置环境变量 / Configure

复制模板并填入 AstroIM 凭证。 / Copy the template and fill in the AstroIM credentials.

```bash
cp .env.example .env.local
```

| 变量 / Variable | 必填 / Required | 说明 / Notes |
| --- | --- | --- |
| `NEXT_PUBLIC_ASTRO_ENVIRONMENT` | 是 / Yes | 运行环境：`test` 或 `prod` / `test` or `prod` |
| `NEXT_PUBLIC_IM_APP_ID` | 是 / Yes | AstroIM 应用 ID / AstroIM app ID |
| `NEXT_PUBLIC_IM_CLIENT_SECRET` | 是 / Yes | AstroIM Web 客户端密钥 / AstroIM Web client secret |
| `NEXT_PUBLIC_IM_NAV_HTTP_URLS` | 是 / Yes | HTTP 导航地址，多个用英文逗号分隔 / HTTP navigation URLs, comma-separated |
| `NEXT_PUBLIC_IM_NAV_WS_URLS` | 是 / Yes | WebSocket 导航地址，多个用英文逗号分隔 / WebSocket navigation URLs, comma-separated |
| `NEXT_PUBLIC_IM_SERVER_URL` | 否 / No | 可选直连网关，跳过导航时填写 / Optional direct gateway, skips navigation |
| `NEXT_PUBLIC_ENABLE_PUBLIC_VOICE` | 否 / No | 是否开启语音房入口，默认 `true` / Voice-room entry, default `true` |
| `NEXT_PUBLIC_ENABLE_AI` | 否 / No | 是否开启 AI 辅助入口，默认 `true` / AI assist entry, default `true` |

`.env.local` 已在 `.gitignore` 中。不要提交真实密钥。修改环境变量后重启开发服务。

`.env.local` is gitignored. Do not commit real secrets. Restart the dev server after changing environment variables.

### 3. 启动与构建 / Run and build

```bash
# 本地开发，默认 http://localhost:3010
# Local dev server, default http://localhost:3010
corepack pnpm dev

# 生产构建，静态导出到 out/
# Production build, static export to out/
corepack pnpm build

# 预览构建产物
# Preview the build
corepack pnpm start

# 类型检查、规范与单元测试
# Typecheck, lint, and unit tests
corepack pnpm typecheck && corepack pnpm lint && corepack pnpm test
```

---

## 目录结构 / Layout

```text
misto/
├── src/
│   ├── app/                 # Next.js App Router：/、/login、/invite
│   ├── adapters/sdk/        # @astro/sdk 适配、连接、实时事件与业务桥接 / SDK adapter, connection, events
│   ├── features/
│   │   ├── shell/           # 主框架、私聊、联系人、通知与设置 / Shell, DMs, contacts, notifications, settings
│   │   ├── cosmos/          # 广场、切换、简报、频道与权限 / Discovery, switcher, brief, channels, roles
│   │   ├── forum/           # 干货、Markdown 编辑器与收藏 / Posts, Markdown editor, saves
│   │   ├── voice/           # 语音房与 1v1 通话（TRTC） / Voice rooms and 1:1 calls
│   │   ├── safety/          # 举报与安全 / Reports and safety
│   │   └── pwa/             # Service Worker 与 PWA / Service worker and PWA
│   └── shared/              # 共享 UI、多语言、提示音与状态 / Shared UI, i18n, sounds, state
├── public/                  # 图标、提示音、封面与 Service Worker / Icons, sounds, covers, service worker
└── vendor/                  # 本地 @astro/sdk 与 @astro/proto / Local SDK packages
```
