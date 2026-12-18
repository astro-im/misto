# Misto · 奇点俱乐部

> **基于 [AstroIM](https://github.com/astro-im)（[`astroim-sdk`](https://github.com/astro-im/astroim-sdk)）开发的现代轻兴趣社群 Web 客户端。**
> 少爬楼，多同频，聚焦 **社群频道 × 干货沉淀 × 实时语音房 × 1 对 1 私聊**。

- **在线 Demo 体验**：[https://misto.astro.codepixel.top/](https://misto.astro.codepixel.top/)（桌面端与移动端浏览器均可直接体验）
- **核心技术栈**：Next.js 15 + React 19 + TypeScript + Tailwind CSS 4 + Jotai + `@astro/sdk` + TRTC

---

## 这个项目是干什么的

Misto 是一个面向兴趣社群与创作者社区的开箱即用 Web 客户端，完整展示了 **AstroIM SDK** 在社群实时通信与协作场景下的落地能力：

### 核心功能一览

- **社群空间（公开 / 私密）**
  - 支持社群广场发现、关键词检索、公开社群访客免加入预览、邀请链接直达与入群审批。
  - 完整的社群角色与权限体系（社群主 / 管理员 / 自定义角色 / 成员），支持禁言、踢出、封禁、角色分配与群主转让。
- **多分组实时频道**
  - 支持频道分组折叠、频道级未读计数、实时消息推送、历史消息分页加载与本地消息缓存瞬开。
  - 支持图片乐观上屏与失败重发、引用回复、消息翻译、撤回、搜索以及成员名片预览。
- **干货长文沉淀区**
  - 内置可视化 Markdown 编辑器（工具栏排版、粘贴/上传插图、实时预览），支持置顶、加精、锁评、审核展示与评论互动。
  - 支持全站「我的收藏」集中管理、Markdown 正文阅读与一键跳回原帖。
- **实时语音房 & 1v1 音视频通话**
  - 基于 RTC（默认 TRTC，可按后台通道切换 Agora/Zego）实现低延迟多人语音房（上麦/下麦、说话声波反馈、麦克风热切换、管理员闭麦）与 1 对 1 实时音视频通话。
- **1 对 1 私聊与联系人**
  - 支持好友申请（收到的 / 我发出的 / 撤回）、在线状态实时推送、非好友私信隐私控制、黑名单与安全举报。
- **实时通知与多端体验**
  - 支持前台即时浮窗与后台浏览器桌面通知（点击直达会话）、3 套本地提示音与 PWA 移动端自适应布局。

---

## 在线 Demo 与凭证申请

- **在线体验**：[https://misto.astro.codepixel.top/](https://misto.astro.codepixel.top/)
- **本地运行需要申请 AstroIM 凭证**：项目通过 `@astro/sdk` 连接 AstroIM 后端服务，本地启动需填写以下环境变量：
  - `NEXT_PUBLIC_IM_APP_ID`（应用 ID）
  - `NEXT_PUBLIC_IM_CLIENT_SECRET`（客户端密钥）
  - `NEXT_PUBLIC_IM_NAV_HTTP_URLS` / `NEXT_PUBLIC_IM_NAV_WS_URLS`（导航网关地址）

如需申请测试环境 **AppID / Secret**、了解 **AstroIM** 接入方案或技术交流，欢迎扫码添加 **代码像素** 微信（备注 **`Misto`**）：

<p align="left">
  <img src="./docs/wechat-contact.jpg" width="220" alt="代码像素微信二维码" />
</p>

> 也可以直接在仓库提交 Issue 联系我们。

---

## 快速开始

### 环境要求

- **Node.js** `>= 20`（推荐 `v22`）
- **pnpm** `9.12.2`（推荐使用 `corepack pnpm`）

### 1. 安装依赖

```bash
corepack pnpm install
```

### 2. 配置环境变量

复制模板并填入申请到的 AstroIM 凭证：

```bash
cp .env.example .env.local
```

核心配置项说明：

| 变量名 | 必填 | 说明 |
| --- | --- | --- |
| `NEXT_PUBLIC_ASTRO_ENVIRONMENT` | 是 | 运行环境：`test` 或 `prod` |
| `NEXT_PUBLIC_IM_APP_ID` | 是 | AstroIM 应用 ID |
| `NEXT_PUBLIC_IM_CLIENT_SECRET` | 是 | AstroIM Web 客户端密钥 |
| `NEXT_PUBLIC_IM_NAV_HTTP_URLS` | 是 | HTTP 导航地址（多个用英文逗号分隔） |
| `NEXT_PUBLIC_IM_NAV_WS_URLS` | 是 | WebSocket 导航地址（多个用英文逗号分隔） |
| `NEXT_PUBLIC_IM_SERVER_URL` | 否 | 可选直连网关地址（跳过导航时填写） |
| `NEXT_PUBLIC_ENABLE_PUBLIC_VOICE` | 否 | 是否开启语音房入口（默认 `true`） |
| `NEXT_PUBLIC_ENABLE_AI` | 否 | 是否开启 AI 辅助入口（默认 `true`） |

> `.env.local` 已加入 `.gitignore`，请勿将真实密钥提交到仓库。修改环境变量后需重启开发服务。

### 3. 启动与构建

```bash
# 启动本地开发服务（默认 http://localhost:3010）
corepack pnpm dev

# 生产构建（静态导出至 out/）
corepack pnpm build

# 静态预览构建产物
corepack pnpm start

# 类型检查 / 代码规范 / 单元测试
corepack pnpm typecheck && corepack pnpm lint && corepack pnpm test
```

---

## 目录结构

```text
misto/
├── src/
│   ├── app/                 # Next.js App Router 页面入口（/、/login、/invite）
│   ├── adapters/sdk/        # @astro/sdk 适配层、连接管理、实时事件同步与业务桥接
│   ├── features/
│   │   ├── shell/           # 主框架、私聊/联系人/通知/设置抽屉与即时浮窗
│   │   ├── cosmos/          # 社群广场、切换器、简报、频道工作台与管理权限
│   │   ├── forum/           # 干货长文区、Markdown 编辑器与全站收藏
│   │   ├── voice/           # 多人语音房与 1v1 音视频通话（TRTC）
│   │   ├── safety/          # 举报与安全风控
│   │   └── pwa/             # Service Worker 多媒体缓存与 PWA 引导
│   └── shared/              # 共享 UI 组件、多语言、提示音与状态管理
├── public/                  # 图标、提示音、预置封面与 Service Worker
└── vendor/                  # 本地 @astro/sdk 与 @astro/proto 依赖包
```
