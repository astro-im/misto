# Misto · 奇点俱乐部

> **简体中文** | [English](./README.en.md)

Misto 是 [AstroIM](https://github.com/astro-im) 的参考项目：一个面向兴趣社群的 Web 客户端，用公开 SDK [`astroim-sdk`](https://github.com/astro-im/astroim-sdk) 接上社群频道、私聊、长文和实时语音。

> **中文官网**：[https://cn.astro-talk.org/](https://cn.astro-talk.org/) · **英文官网**：[https://astro-talk.org/](https://astro-talk.org/) · **在线体验**：[https://misto.astro.codepixel.top/](https://misto.astro.codepixel.top/)  
> **SDK**：[astro-im/astroim-sdk](https://github.com/astro-im/astroim-sdk) · **架构课程**：[im-architecture-playbook](https://github.com/astro-im/im-architecture-playbook)

---

## 它接上了哪些能力

| 能力 | 在 Misto 里的位置 |
| :--- | :--- |
| 登录、连接与会话恢复 | `@astro/sdk` 适配层，单实例连接，消息走实时事件 |
| 社群、频道与未读 | 广场、频道分组、历史分页、本地缓存 |
| 1 对 1 与联系人 | 好友申请、在线状态、非好友私信隐私、黑名单 |
| 富媒体 | 图片先上屏与失败重发，引用、翻译、撤回、搜索 |
| 实时音视频 | 多人语音房与 1 对 1 通话。默认 TRTC，可切 Agora / Zego |
| 通知 | 前台浮窗、浏览器桌面通知、本地提示音、PWA |

技术栈：Next.js 15、React 19、TypeScript、Tailwind CSS 4、Jotai、`@astro/sdk`、TRTC。

---

## 功能

### 社群

公开或私密。广场可发现、可检索；公开社群支持访客预览。邀请链接直达，入群可审批。角色有社群主、管理员、自定义角色和成员，支持禁言、踢出、封禁、分配角色和转让群主。

### 频道

频道可分组折叠，未读按频道计算。消息实时下发，历史上拉分页，本地缓存用来打开即见。成员名片可预览。

### 干货

长文使用可视化 Markdown 编辑器，支持排版、插图和预览。帖子可置顶、加精、锁评和审核后展示，并带评论。收藏集中在「我的收藏」，阅读页可以回到原帖。

### 语音与通话

语音房支持上麦、下麦、说话提示、切换麦克风和管理员闭麦。1 对 1 为实时音视频。RTC 通道默认 TRTC，由后台配置切换 Agora 或 Zego。

### 私聊

好友申请可以接收、发出和撤回。在线状态实时推送。非好友私信有单独的隐私开关，并提供黑名单和举报。

### 通知

前台用浮窗，浏览器在后台时用桌面通知，点击进入对应会话。内置 3 套提示音。移动端走 PWA 布局。

---

## 在线体验与联系

桌面和手机浏览器都可以打开：[https://misto.astro.codepixel.top/](https://misto.astro.codepixel.top/)

本地运行需要 AstroIM 的 AppID 与客户端密钥。扫码添加星轨IM 微信，备注 `Misto`。也可以发邮件到 `contact@astro-talk.org`，或在本仓库提 Issue。

<p align="left">
  <img src="./docs/wechat-contact.jpg" width="240" alt="星轨IM 微信二维码" />
</p>

- 中文官网：[https://cn.astro-talk.org/](https://cn.astro-talk.org/)
- 英文官网：[https://astro-talk.org/](https://astro-talk.org/)
- Telegram：[@AstCloud](https://t.me/AstCloud)
- 技术支持：`support@astro-talk.org`

---

## 快速开始

环境：Node.js `>= 20`（推荐 v22），pnpm `9.12.2`。

```bash
corepack pnpm install
cp .env.example .env.local
corepack pnpm dev
```

开发服务默认是 [http://localhost:3010](http://localhost:3010)。`.env.local` 已在 `.gitignore` 中，不要提交真实密钥。改完环境变量后重启开发服务。

| 变量 | 必填 | 说明 |
| :--- | :---: | :--- |
| `NEXT_PUBLIC_ASTRO_ENVIRONMENT` | 是 | `test` 或 `prod` |
| `NEXT_PUBLIC_IM_APP_ID` | 是 | AstroIM 应用 ID |
| `NEXT_PUBLIC_IM_CLIENT_SECRET` | 是 | AstroIM Web 客户端密钥 |
| `NEXT_PUBLIC_IM_NAV_HTTP_URLS` | 是 | HTTP 导航地址，多个用英文逗号分隔 |
| `NEXT_PUBLIC_IM_NAV_WS_URLS` | 是 | WebSocket 导航地址，多个用英文逗号分隔 |
| `NEXT_PUBLIC_IM_SERVER_URL` | 否 | 直连网关。填写后跳过导航 |
| `NEXT_PUBLIC_IM_ALLOW_INSECURE_TRANSPORT` | 否 | 是否允许非 TLS 传输，默认 `false` |
| `NEXT_PUBLIC_ENABLE_PUBLIC_VOICE` | 否 | 语音房入口，默认 `true` |
| `NEXT_PUBLIC_ENABLE_AI` | 否 | AI 辅助入口，默认 `true` |
| `NEXT_PUBLIC_ENABLE_OAUTH` | 否 | 第三方登录入口，默认 `false` |
| `NEXT_PUBLIC_ENABLE_GOOGLE_LOGIN` | 否 | Google 登录，默认 `false` |

```bash
corepack pnpm build    # 静态导出到 out/
corepack pnpm start    # 预览构建产物
corepack pnpm typecheck && corepack pnpm lint && corepack pnpm test
```

---

## 目录

```text
misto/
├── src/
│   ├── app/                 # /、/login、/invite
│   ├── adapters/sdk/        # @astro/sdk 连接、事件与业务桥接
│   ├── features/
│   │   ├── shell/           # 主框架、私聊、联系人、通知、设置
│   │   ├── cosmos/          # 广场、频道与权限
│   │   ├── forum/           # 干货与 Markdown 编辑器
│   │   ├── voice/           # 语音房与 1 对 1 通话
│   │   ├── safety/          # 举报
│   │   └── pwa/             # Service Worker 与 PWA
│   └── shared/              # UI、多语言、提示音、状态
├── public/
└── vendor/                  # 本地 @astro/sdk 与 @astro/proto
```
