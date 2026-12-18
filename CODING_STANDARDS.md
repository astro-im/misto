# Misto · 奇点俱乐部代码与架构规范

本文约定 `misto` 仓库（含当前 `prototype/` 与后续 Next.js 工程）的目录结构、模块边界、样式工程化、权限隔离与安全合规底线。

---

## 1. 技术栈与包管理

- **框架**：Next.js（App Router）+ React 19 + TypeScript（`strict: true`）+ Tailwind CSS。
- **包管理**：统一使用 `pnpm`，严禁混用 `npm` / `yarn` 或提交个人本地 `link:` 依赖。
- **底层 IM 能力**：统一复用 `@astro/sdk`；`misto` 为独立终端产品，不直接耦合 `../im-web` 的页面组件。

---

## 2. 目录结构与单向依赖

正式工程落地时严格遵守以下目录分层与单向依赖：`app → features → shared/ui & adapters → @astro/sdk`：

```text
misto/
├── prototype/                  # 模块化交互原型（定稿冻结参考）
│   ├── index.html              # 纯语义化结构
│   ├── styles/
│   │   ├── tokens.css          # 晨雾星尘语义变量与动效
│   │   └── components.css      # 按钮、同心分段开关、卡片等共享样式
│   └── js/
│       ├── store.js            # 领域状态、数据与权限判断
│       └── app.js              # 视图渲染与二三级弹窗交互
├── src/                        # 后续正式 Next.js 工程
│   ├── app/                    # 仅负责路由装配、Layout 与全局 Provider
│   ├── features/               # 按业务域内聚（互不反向引用）
│   │   ├── auth/               # 登录、验证码、协议强校验
│   │   ├── cosmos/             # 宇宙切换、简报、频道、管理浮层、权限矩阵
│   │   ├── forum/              # 干货列表、详情子评论、帖子管理
│   │   ├── voice/              # 语音沙龙、上下麦、纪要分享卡
│   │   ├── dm/                 # 1 对 1 私聊、翻译、撤回、音视频通话
│   │   ├── contact/            # 纯粹联系人、好友申请、个人邀请
│   │   ├── ai/                 # 个人 AI 空间、悬浮光球、@奇点、一句话建社群
│   │   └── safety/             # 反诈提示、统一举报与拉黑、黑名单、注销
│   ├── adapters/               # 对接 @astro/sdk 与轻量 LLM API 的窄契约适配层
│   └── shared/                 # 共享基础组件（Button, SegmentedControl, Dialog, Drawer）与工具
├── PRODUCT.md                  # 产品定位、推广点与 MVP/V1.5 边界
├── DESIGN.md                   # 晨雾星尘视觉与交互规范
└── CODING_STANDARDS.md         # 本文件
```

- **禁止跨 feature 耦合**：`features/dm` 不得直接读取 `features/cosmos` 的内部状态；跨模块交互通过全局壳状态或 ID/意图回调传递。
- **薄客户端原则**：协议重连、消息 ACK、去重排序、本地缓存与同步游标归 `@astro/sdk`；前端组件只订阅实际展示字段，切页与卸载必须清理订阅。完整接入约定、零轮询状态边界、好友/社群双在线链路隔离及加密图片规范详见 [docs/SDK_INTEGRATION_SPEC.md](./docs/SDK_INTEGRATION_SPEC.md)。

---

## 3. 样式与组件工程规范

1. **严格绑定语义变量**：所有颜色、边框、阴影必须引用 [DESIGN.md](./DESIGN.md) 定义的 CSS 变量（`var(--e-*)`），**禁止在 feature 代码中写死十六进制色值**。
2. **禁止覆盖隐藏工具类**：自定义组件类（如 `.pill`、`.seg-track`）不得覆盖 Tailwind 的 `.hidden` 或条件渲染；React 工程中优先使用条件渲染（`{visible && ...}`）控制权限显隐，而非仅靠 CSS 隐藏。
3. **公共组件收口**：出现两次以上的 UI 模式（`Button`、`SegmentedControl`、`Dialog`、`Drawer`、`ConfirmModal`、`ReportModal`）必须抽入 `shared/ui`，确保圆角、高度与焦点环全站一致。
4. **大数据量性能约束**：频道列表、消息流、干货列表与私聊列表均需支持关键字过滤与分页/按需加载，不一次性全量预取所有频道的历史消息或所有成员详情。

---

## 4. 权限隔离与特性开关

1. **权限判断收口**：所有角色权限判断统一经 `hasPermission(permCode)` 与 `canAccessChannel(channel)`，禁止在页面里散落 `role === 'admin'` 硬编码。
2. **UI 零泄露**：
   - 普通成员视角下，未授权私有频道、顶部「管理」入口、帖子管理操作栏、通知审批卡均**不渲染 DOM**；
   - 管理员无 `manage_roles` 权限时，管理浮层自动隐藏「角色权限」Tab 并禁用成员角色修改。
3. **按发行渠道特性开关（应对国内合规与首发节奏）**：
   - 通过构建期开关隔离高敏模块：`NEXT_PUBLIC_ENABLE_AI`（AI 助理）、`NEXT_PUBLIC_ENABLE_PUBLIC_VOICE`（公开语音房）；
   - 关闭开关时，对应入口与路由优雅降级，不出现死链或空白区块。

---

## 5. 安全、合规与代码质量

- **禁止泄露敏感信息**：`NEXT_PUBLIC_*` 严禁放入密钥、长期令牌或内部管理凭证；所有用户可见错误均归一化为友好中文提示，不透出原始异常堆栈。
- **防重入与状态保护**：所有写操作（发送、撤回、举报、授权、删帖、登录）必须做提交中锁定，失败时保留用户输入并允许重试；危险操作（删除/解散/转让/注销）必须经统一二次确认弹窗。
- **合规硬校验**：登录页协议复选框默认未勾选，未勾选时手机号与第三方登录均拒绝提交；iOS 接入微信等任意三方登录时必须同步提供 **Sign in with Apple**，国内首次三方登录需完成手机号实名绑定；举报弹窗支持同步拉黑，黑名单变更实时生效。
- **命名与注释**：文件与组件使用 `PascalCase`，Hook 使用 `useXxx`，工具与变量使用 `camelCase`；文件头部用一句简体中文说明职责，注释重点解释 *why*（业务边界与约束），不写废话注释。
- **交付前检查**：每次改动完成后必须通过 `pnpm typecheck`、`pnpm lint`、`pnpm test` 与 `pnpm build`，并对关键主链路（登录、频道、干货、私聊、三角色验权、举报拉黑）做真机/浏览器验收。
