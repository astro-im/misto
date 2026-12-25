---
name: misto-sdk-and-deploy
description: >-
  Pack and update local @astro/sdk or @astro/proto tarballs into misto/vendor/,
  run the full Misto static-export build gate, and deploy out/ to the Misto test
  server (misto.codepixel.top). Use when the user asks to pull/update SDK
  changes, repackage local SDK 1.1.5, build static assets, or deploy/troubleshoot
  the test environment.
---

# Misto SDK 本地打包与测试服部署指南

> **授权门禁**：部署测试服、修改远端 Caddy 配置、执行 `git commit` / `git push` 均须当前用户明确要求；本地开发严禁运行 `im-proto/release.sh` 或 `js_sdk` 远端发包脚本。

## 1. 环境命令约定

非交互式 Shell 下若无全局 `pnpm`，统一通过 `corepack pnpm` 执行所有脚本。

## 2. 从本机 Astro 工作区同步并打包 `@astro/sdk`

当上游 `/Users/dylan/workspace/Astro/sdks/js_sdk` 有未发版或同版本（如 `1.1.5`）更新需要合入 `misto` 时：

1. **拉取并构建上游 SDK**：
   ```bash
   cd /Users/dylan/workspace/Astro/sdks/js_sdk
   git pull --ff-only
   corepack pnpm run build:all
   npm pack
   ```
2. **覆盖本仓离线制品并刷新锁文件 Integrity**：
   ```bash
   cp /Users/dylan/workspace/Astro/sdks/js_sdk/astro-sdk-1.1.5.tgz /Users/dylan/workspace/misto/vendor/astro-sdk-1.1.5.tgz
   rm -f /Users/dylan/workspace/Astro/sdks/js_sdk/astro-sdk-1.1.5.tgz
   cd /Users/dylan/workspace/misto
   corepack pnpm install --no-frozen-lockfile
   ```
   - 核对 `git diff pnpm-lock.yaml`，确保仅 `@astro/sdk` 的 `integrity` 变更，不顺带升级无关依赖。

## 3. 全量质量门禁与干净静态构建

`next.config.mjs` 使用 `output: "export"` 导出至 `out/`。构建前必须清理 `.next` 与 `out` 防止开发态与导出态 manifest 互相污染：

```bash
cd /Users/dylan/workspace/misto
corepack pnpm run i18n:check && \
corepack pnpm run typecheck && \
corepack pnpm run lint && \
corepack pnpm run test && \
rm -rf .next out .next-build && \
corepack pnpm run build
```

## 4. 测试服拓扑与原子部署（仅在用户明确指令部署时执行）

- **访问域名**：`https://misto.codepixel.top/`
- **主机与静态目录**：`root@60.204.186.3:/opt/misto`
- **Caddy 站点配置**：`/etc/caddy/sites/misto.caddy`
  - `/_next/static/*`：`Cache-Control: public, max-age=31536000, immutable`
  - HTML 与其余回退路由：`Cache-Control: no-cache`
  - 同源反向代理（规避 HTTPS 混合内容与跨域慢链路）：
    - `/api/nav/*` → `127.0.0.1:18080`（`im-nav` HTTP）
    - `/nav-ws` → `127.0.0.1:18889`（`im-nav` WebSocket）
    - `/im*` → `127.0.0.1:3003`（`im-cnn` WebSocket）

### 原子发布命令
```bash
tar -C /Users/dylan/workspace/misto/out -czf - . | ssh -o BatchMode=yes -o ConnectTimeout=10 root@60.204.186.3 'set -e
rm -rf /opt/misto.next
mkdir -p /opt/misto.next
tar -C /opt/misto.next -xzf - 2>/dev/null
chmod -R a+rX /opt/misto.next
rm -rf /opt/misto.prev
if [ -d /opt/misto ]; then mv /opt/misto /opt/misto.prev; fi
mv /opt/misto.next /opt/misto
rm -rf /opt/misto.prev
'
```
发布后执行 `curl -sI https://misto.codepixel.top/` 校验返回 `HTTP/2 200` 与 `cache-control: no-cache`。
