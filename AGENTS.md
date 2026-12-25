# Misto · 奇点俱乐部（AGENTS.md）

Misto 是基于 `@astro/sdk` 构建的独立轻兴趣社群 Web 客户端（Next.js 15 静态导出 `output: "export"` + React 19 + TypeScript + Tailwind CSS 4 + Jotai）。

## 1. 文档索引（按触发场景按需读取）

- **架构分层、权限隔离与合规红线**：改动目录结构、跨 `features/*` 状态流转、权限判断或登录/举报流程前，读 [CODING_STANDARDS.md](./CODING_STANDARDS.md)。
- **视觉令牌与布局防回归规范**：改动页面布局、背景、配色、弹窗或滚动定位前，读 [DESIGN.md](./DESIGN.md)：
  - 一律绑定 `var(--e-*)` 语义令牌；全域背景统一复用 `<AmbientBackdrop />`。
  - 主壳体保持 `h-dvh overflow-clip`；消息跳转与吸底只操作局部滚动容器 `scrollTop`，**全仓禁用 `Element.scrollIntoView()`**（会带动祖先容器把顶栏推出视口）。
  - 可滚动 `Dialog` 内容区保持 `flex-col [&>*]:shrink-0`，防止内部 `overflow-hidden` 子块被压缩裁切；建群等表单保持单屏克制，不堆叠复杂分组/权限树。
- **产品范围与特性开关**：核对 MVP / V1.5 功能边界或 `NEXT_PUBLIC_ENABLE_*` 开关降级行为时，读 [PRODUCT.md](./PRODUCT.md)。
- **`@astro/sdk` 接入与踩坑规范**：改动连接恢复、导航选路、事件订阅、好友/社群双在线链路、干货帖预览状态、加密图片或 AI 上下文前，读 [docs/SDK_INTEGRATION_SPEC.md](./docs/SDK_INTEGRATION_SPEC.md)：
  - 严禁 `setInterval` 轮询业务接口；`smartLogin` 必须保留 `ensureSmartLoginPromotesConnection` 正式连接提升包装。
  - 帖子 `previewApproved = false` 表示**「未开放对外预览 / 仅群内可见」**（群内成员发帖立即可见），禁止标为橙色警告态「待审核 / 未审核」。
  - `public/sw.js` 仅缓存固定静态图标音效与去签名媒体资源，禁止 `respondWith` 拦截 HTML 导航、`/_next/*` 或 `/api/nav/*`。

## 2. SDK 依赖与联调约定

- 本仓通过 `vendor/astro-proto-*.tgz` 与 `vendor/astro-sdk-*.tgz` 锁定离线制品包，保证脱离内部私服亦可独立安装与构建。
- 升级本地 SDK 制品包或打包部署测试服时，按 [.agents/skills/misto-sdk-and-deploy/SKILL.md](./.agents/skills/misto-sdk-and-deploy/SKILL.md) 技能步骤执行（若终端环境未暴露全局 `pnpm`，统一使用 `corepack pnpm`）。

## 3. 交付门禁与安全边界

- **本地质量门禁**：交付代码前依次通过 `pnpm run i18n:check && pnpm run typecheck && pnpm run lint && pnpm run test && pnpm run build`。
- **外部操作授权**：未经用户当前指令明确要求，不擅自执行 `git commit`、`git push` 或远端测试服/线上部署。
- **安全底线**：不在源码、单测、文档或日志中硬编码私钥、Token、云厂商 AK/SK 或真实用户隐私正文；不将传输层加密混淆宣称为端到端加密（E2EE）。
