# Misto · `@astro/sdk` 客户端集成规范

> **适用基线**：`@astro/sdk@1.1.5` / `@astro/proto@1.1.5`（浏览器入口 `@astro/sdk/browser` 与认证入口 `@astro/sdk/browser/auth`）  
> **定位**：沉淀 Misto（奇点俱乐部）全量接入 AstroIM 过程中验证通过的**架构边界、同步状态机、常见踩坑与验收红线**，供后续功能迭代与多端（Web / RN / Flutter）对照复用。

---

## 1. 分层架构与初始化规范

### 1.1 单向依赖与薄客户端原则
- 严格遵守单向依赖：`app → features → shared & adapters/sdk → @astro/sdk`。
- **底层归 SDK，视图归前端**：WebSocket 选路竞速、传输层帧加密握手、心跳重连、消息 ACK、Outbox 队列与 IndexedDB 本地库均由 `@astro/sdk` 托管；前端集中在 [MistoSdkProvider.tsx](../src/adapters/sdk/MistoSdkProvider.tsx) 管理会话生命周期，在 [mistoSdkSync.ts](../src/adapters/sdk/mistoSdkSync.ts) 统一收口下行事件到 Jotai 原子状态，业务组件禁止散落裸 `client.listen(...)`。
- **成对注销**：任何 `client.*.on(event, fn)`、`client.listen(...)`、`client.connection.watch(...)` 及防抖定时器，必须在 `useEffect` 清理函数中成对 `off` / `cancel`，杜绝切页后幽灵回调写脏状态。

### 1.2 平台入口、日志降噪与安全边界
- **必须使用带 Runtime 的浏览器入口**：从 `@astro/sdk/browser`（及登录态前的 `@astro/sdk/browser/auth`）导入，禁止从裸 `@astro/sdk` 直接 `new IMClient(config)`。
- **日志分级（防 Next.js 开发态红屏）**：初始化 `IMClient` 时显式设置 `logLevel: "warn"`。可自动恢复的网络闪断在 SDK 内走 `warn`，仅鉴权失效、被踢下线等不可恢复故障才输出 `error`，避免触发 Next.js Dev Overlay 全屏红屏。
- **加密术语与凭证铁律**：
  - 严禁在 `NEXT_PUBLIC_*`、前端源码、测试夹具或日志中硬编码私钥、长期 Token 或管理端密钥。
  - **严禁混淆加密层级**：传输层跳段加密（TLS / ECDH 帧加密，由 SDK 自动协商）与聊天附件加密（`AES-256-GCM` 一图一密）**不等于**端到端加密（E2EE），文案与代码注释不得越界宣称。

### 1.3 会话恢复正式连接提升、HTTPS 导航过滤与首屏解耦
- **`USER/refreshToken` 临时连接陷阱与正式连接提升**：
  - 服务端 `im-cnn` 在 `$sys/auth`（SCRAM）完成后仅处于 `SCRAM_AUTHENTICATED`（临时连接白名单，仅放行 `APP/*`、`USER/refreshToken`、`CONTACT/list`，会直接拦截丢弃 `CMTY/*`、`CONVERSATION/*`、`RTC/*`）。
  - `@astro/sdk@1.1.5` 的 `smartLogin()` 在本地 `im_token` 过期而 `im_refresh_token` 有效时仅执行 `USER/refreshToken`（服务端 `flip()` 直回，不触发 `CnnCallbackActor` 提升连接）。所有 `createClient` 实例必须经 [imClient.ts](../src/adapters/sdk/imClient.ts) 的 `ensureSmartLoginPromotesConnection` 包装：一旦检测到本次 `smartLogin()` 未经过成功的 `authWithToken` / `login`，立即用新签发的 `token` 补发一次 `authWithToken(token)` 将连接提升至 `FULLY_AUTHENTICATED` 正式连接，同时保留 `currentRefreshToken` 内存态（同时覆盖冷启动与断线重连 `resumeSessionAfterReconnect`）。
- **HTTPS 混合内容过滤与慢节点淘汰**：
  - 在 `https:` 页面下必须通过 `filterNavUrlsForProtocol` 剔除非本机回环的 `http://`、`ws://` 导航源，杜绝浏览器 Mixed Content 拦截报错；并通过 `evictStaleNavWinnersIfNeeded` 清理 `localStorage` 中指向跨国慢域名或明文源的历史 `astro:nav-dial:*:winner:*` 胜出缓存，确保同源反代节点参与首轮竞速。
- **首屏骨架与慢会话同步解耦**：
  - 冷启动登录后，`sdkSyncingAtom`（控制 `<MistoShellSkeleton />`）仅等待 `syncCosmosList`（`CMTY/joined` + `CMTY/discover`）落地即立即释放，不得与 `syncDmAndContacts`（`CONVERSATION/sync` 长超时）捆绑在同一 `Promise.allSettled` 中阻塞主界面首屏。

---

## 2. 核心同步铁律：零定时轮询（Zero Polling）

全站严禁使用 `setInterval` 轮询在线状态、未读数、成员列表或会话摘要。所有状态同步必须由 **「实时下行事件 + 明确的状态边界单次校准」** 驱动：

| 状态边界 | 单次校准动作 | 持续期间增量来源 |
|---|---|---|
| 登录成功 / 会话恢复 | 拉取已加入社群 + 会话/好友/申请/黑名单 + 批量校准好友在线 + 已加入社群 `cmty.onlineCount` + `rtc.pending()` | 各模块实时事件 |
| 切换当前社群（`activeCosmosKey`） | 立即清空上一社群消息/成员/帖子视图态，并发拉取 `cmty.info`、`onlineCount`、分组/频道、`channelUnreads`、`listMembers(onlineFirst)`、角色与入群申请 | `member:changed`、`channel:unread`、`channel:read`、`voice:stateChanged` |
| 切换当前频道（`activeChannelId`） | 命中内存快照则 0ms 先渲染并后台 `cmch.pull` 补洞；未命中则并行 `enterChannel` + `getHistory` | `CMCH/push`、`channel:unread` |
| 打开社群大厅 / 右侧成员栏 / 成员弹窗 | 单次校准已加入社群 `onlineCount` 或当前社群 `onlineCount + listMembers(onlineFirst)` | 打开期间监听 `member:changed`（1s 防抖），关闭即 `off` |
| 打开单聊会话 / 同意好友 / 解除拉黑 | 对目标好友执行一次 `client.online.checkOnlineStatus(peerId)` | `contact:presence` |
| 断线重连恢复（`availability: offline → online`） | 活跃频道增量 `pull` + 当前社群 `onlineCount & listMembers` + 好友列表 `batchCheckOnlineStatus` | 恢复正常事件流 |

---

## 3. 在线状态双链路隔离规范（高频踩坑点）

**好友绿点**与**社群成员绿点**在服务端权限模型、隐私开关与底层协议上**完全独立**，严禁混入同一状态源或交叉调用：

| 维度 | 好友 / 1v1 私聊在线态 | 社群在线人数与成员绿点 |
|---|---|---|
| **查询接口** | `client.online.checkOnlineStatus(uid)` / `batchCheckOnlineStatus(uids)`（上限 100） | `client.cmty.listMembers({ communityId, sortBy: 'onlineFirst', isOnline?, keyword? })`（读取 `member.isOnline`）、`client.cmty.onlineCount(communityId)`、单查 `client.cmty.getMember(communityId, uid)` |
| **实时/变更事件** | `client.contact.on("contact:presence", ({ userId, isOnline }) => …)` | 无逐人上下线推送；监听 `client.cmty.on("member:changed", …)`，仅当停留在当前 `communityId` 时按 **~1s 防抖**合并重拉 `onlineCount` 与第 1 页成员 |
| **权限与隐私约束** | 仅对**本人或好友**成立；查非好友直接整单报错 `305` | 仅对**本社群成员**成立（未加入的发现页卡片禁止调 `onlineCount`）；受成员个人社群隐私 `privacySettings.showOnlineStatus` 控制 |
| **状态写入目标** | 仅更新 `dmPeersAtom` | 仅更新 `cosmosListAtom[i].online` 与 `cosmosMembersAtom`（见 [communityPresence.ts](../src/features/cosmos/communityPresence.ts)） |

### 严禁事项
1. **严禁对社群成员列表或成员名片调用 `client.online.checkOnlineStatus`**：非好友必报 `305`，且会绕过对方在该社群关闭的「展示我的在线状态」（`showOnlineStatus: false`）。
2. **严禁把 `contact:presence` 同步写进 `cosmosMembersAtom`**，也严禁从社群成员名片发起临时私聊时把社群 `member.online` 直接拷给 1v1 `DmPeer.online`。
3. **严禁调用 `PRESENCE` 模块**（`watchPresence` / `setPresence` / `presence:update` 在 SDK 中未实现，调用即抛错）。
4. **严禁拿语音频道在房人数（`voiceOnlineCount`）冒充社群在线人数**，或在 `online === 0` 时用 `members.length` / `|| 1` 虚标在线人数。

---

## 4. 社群与文字频道集成规范

### 4.1 频道切换竞态防护与缓存
- **在途请求隔离**：切换频道时必须用 `loadedChannelIdRef` / 请求世代号校验异步返回目标与当前 `activeChannelId` 一致后才允许落状态与写缓存（`channelMsgCache`），防止慢请求把旧频道历史写进新频道 key。
- **默认频道选择**：进入社群或当前频道失权不可见时，统一通过 [channelSelection.ts](../src/features/cosmos/channelSelection.ts) 优先回落到**有权限访问的文字频道**，避免新成员（尤其是邀请码进群）一进入就直接落入语音频道。
- **草稿按会话隔离**：频道与私聊输入框草稿及待引用回复均绑定具体 `channelId` / `peerId`（[useConversationDraft.ts](../src/shared/lib/useConversationDraft.ts)），切频道不串草稿。
- **引用回复（`REPLY`）与点击跳转定位**：频道与单聊引用已确认消息时统一走 `client.message.reply` 发送标准 `REPLY`（携带 `referenceMsgId` 与 `referenceContent` 快照），收件与历史解析经 [messageReply.ts](../src/shared/lib/messageReply.ts) 同时兼容标准 `REPLY` 载荷与旧版 `> 作者：摘要\n正文` 历史消息；点击引用条优先在当前屏按 `replyToId` 定位并居中高亮，未命中时自动向前分页补拉历史（可中断）再定位。

### 4.2 频道未读、多端已读游标与自发消息
- **初始化未读**：进入社群时调用 `client.cmty.channelUnreads(communityId)` 获取服务端持久化未读数与 `hasMention`，结合本地 `localStorage` 兜底。
- **多端已读消红点**：监听 `client.cmty.on("channel:read", ({ channelId, unreadCount }) => …)` 对齐同账号其他端的已读进度。
- **可见即上报 & 自发消息推进游标**：
  - 用户正处于该活跃文字频道（页面聚焦、无全屏抽屉遮挡）收到新消息时，调用幂等单调的 `client.cmch.markRead(channelId, seq)`。
  - **本端发送文字或图片成功后**，必须用回执中的 `conversationSeq` 主动调一次 `client.cmch.markRead(channelId, seq)`，并用 [selfSendGuard.ts](../src/shared/lib/selfSendGuard.ts) 标记 `serverMsgId` / `clientMsgId`，防止自发消息回推被计入未读或重复响铃。

### 4.3 频道历史检索与社群生命周期
- **服务端检索**：使用 `client.cmch.searchMessages(channelId, query, { signal })`（社群级跨可见频道用 `client.cmty.searchMessages`），配合 300ms 输入防抖与 `AbortController` 取消上一次未完成检索；不要混用单聊/群聊的 `archive.searchMessages`。
- **一句话建社群**：`client.ai.bootstrapUniverse` 仅用于生成社群名称、分类、简介、准入规则与频道草案并**自动回填表单**，必须保留完整硬性配置项由人工审核确认后再调 `client.cmty.create`（[CreateCosmosDialog.tsx](../src/features/cosmos/components/CreateCosmosDialog.tsx)）。
- **解散社群**：调用解散接口成功后，必须立即清理当前 `activeCosmosKey` 并跳回社群大厅 / 启程主页面，不可停留在已失效社群上下文中。

---

## 5. 1v1 私聊、联系人与用户资料一致性规范

### 5.1 用户昵称/头像实时解析（消除 `userId` 裸露）
- **根因背景**：服务端社群成员表、历史好友申请可能保存入群/申请当时的静态快照，或因 `nickname == accountId` 过滤返回空昵称，而 `client.user.getCachedProfile(uid)` 可能命中空值或 `userId` 占位。
- **统一解析准则**：
  1. 凡展示用户昵称/头像处（联系人、单聊、好友申请、黑名单、社群成员栏、成员名录、成员管理、频道消息、干货帖、陌生来电），统一走 `resolveUserProfiles(client, userIds)`（[mistoSdkSync.ts](../src/adapters/sdk/mistoSdkSync.ts)）。
  2. **占位判定**：`!name?.trim() || name.trim() === userId` 一律视为未命中有效昵称，分批（每批 ≤ 50）请求 `client.user.batchPublicInfo(batch)` 补齐真实昵称与头像（若好友设置了本地 `remark` 备注，则备注优先级最高）。
  3. **实时联动**：全局监听 `client.user.on("profileChanged", …)` 与 `client.contact.on("contact:updated", …)`，一旦变更立即联动刷新 `dmPeersAtom`、`cosmosMembersAtom`、当前频道消息列表、频道内存缓存与干货帖作者名。

### 5.2 非好友私信双闸门与确定性错误直透
- **双闸门提示**：同社群非好友能否发起私信，同时取决于「社群级开关 + 对方本社群隐私 `allowPrivateChat` + 对方全局消息隐私」。成员名片通过 `client.cmty.checkPrivateChat(communityId, targetUid)` 预检并将内部原因归一化为用户可读文案（[memberPolicy.ts](../src/features/cosmos/memberPolicy.ts)）。
- **拒绝码不重试**：发送私信遇到 `11033100`（detail `310`，对方不允许非好友私信）属于 SDK 不可重试业务拒绝，前端直接透传明确提示并引导发送好友申请，不做超时轮询兜底。

### 5.3 会话滚动吸底、禁用 `scrollIntoView` 与中文输入法（IME）防误发
- **全仓禁用 `Element.scrollIntoView()`**：在嵌套 `h-dvh` 壳体中调用 `scrollIntoView()` 会连带滚动外层祖先容器，导致整屏顶栏被推出视口。引用跳转统一通过 [messageReply.ts](../src/shared/lib/messageReply.ts) 的 `scrollChildIntoContainerCenter` 计算目标相对消息列表容器的 `scrollTop`；频道切换与底部吸底结合 `ResizeObserver` 与用户主动上滚意图判断，仅操作消息滚动容器自身。
- **未读跳转稳定吸底**：从通知/未读入口跳入单聊时，除首帧滚到底外，需在短时间窗口（如 `dmStickToBottomUntilRef`）及图片 `onLoad` 高度变化时持续锚定底部，避免因消息异步补齐或图片撑高停在倒数第几条。
- **IME 合成态保护**：所有聊天与评论输入框监听 `onKeyDown` 回车发送时，必须判断 `e.nativeEvent.isComposing || e.keyCode === 229`，处于中文/日文输入法选词上屏阶段严禁触发发送。

---

## 6. 媒体图片与私有附件加密规范（AES-256-GCM）

### 6.1 发图与收图标准链路
- **禁止旧式 Markdown 文本发图**：所有新发聊天图片统一走标准 `IMAGE` 消息与 `AES-256-GCM` 一图一密加密：
  - **1v1 单聊**：`client.attachment.uploadFile(file, { scene: "message", encrypt: true, messageTarget: { conversationType: " single/CHAT ", targetId } })` + `client.message.sendImageMessage(...)`（或 `client.message.sendImage`）。
  - **社群文字频道**：优先调用 `client.cmch.sendImage(channelId, { file, fileName, mimeType })`（SDK 自动加密上传、发送标准 `IMAGE` 并绑定发送方本地明文缓存）。
  - **公开资料展示图**（用户头像 / 社群头像 / 社群封面）：使用 `uploadAvatar` / `uploadCommunityAvatar` / `uploadCommunityCover`，捕获 SDK 前置预检 `ValidationError`（扩展名、MIME 与 20MB 大小校验）并给出友好提示。
- **收图严禁裸 `<img>` 直连密文 URL**：
  - 凡携带 `originalEncryption` / `thumbnailEncryption` 元数据的聊天图片，统一交由 [ChatImageBubble.tsx](../src/shared/ui/ChatImageBubble.tsx) 调用 `client.attachment.downloadChatAttachment({ conversationId / channelId, serverMsgId, seq, role, url, encryption })` 拉取并校验解密为本地 `blob:` URL 后渲染。
  - **实时首帧 `seq` 补齐**：实时推送首帧若 `conversationSeq` 尚未落完本地库，先经 `resolveChatAttachmentSeq`（`client.findByServerId` 短暂重试）补齐正整数 `seq` 再下载，避免误落入失败态。

### 6.2 图片交互与国际化预览规范
- **发送方体验**：本地发出瞬间保留 `blob:` 原图预览；若发送失败，**在原图预览之上叠加半透明失败遮罩与「重发」按钮**，禁止让发送方自己刚发的图裂开不可见。
- **接收方体验**：加载中展示骨架 shimmer 占位；解密或网络失败时展示统一的失败占位卡（「图片加载失败 · 点击重新拉取」），点击即可原地重拉。
- **会话列表与浮窗通知预览**：所有图片消息在会话摘要、顶栏浮窗与桌面通知中统一经 [formatMessagePreview.ts](../src/shared/lib/formatMessagePreview.ts) 渲染为国际化占位（`[图片]` / `[Image]` / `[画像]`），**严禁暴露底层文件名**。

---

## 7. 干货帖（Article）、音视频（RTC）、AI 与安全治理规范

1. **干货帖（`client.cmch` 文章族）与对外预览可见性语义**：
   - 拉取频道帖子前先校验 `channel.articleEnabled === true`（未开通频道调 `listArticles` 会返回 `21051100`）；切换开关仅走 `cmch.setArticleChannel`。
   - **对外预览可见性文案边界**：帖子发布后**社群内成员立即可见**；`previewApproved`（`preview_approved`）仅控制是否开放给非社群成员对外预览。`previewApproved = false` 必须展示中性灰标 **「未开放对外预览 / 仅群内可见」**，`true` 展示 **「已开放对外预览」**，严禁标为橙色警告态「待审核 / 未审核」误导作者以为群内不可见。
   - 所有更新与治理操作必须传入正整数乐观锁 `expectedVersion`（`>= 1`）与幂等 `requestId`；**关闭对外预览（`revokeArticlePreviewApproval`）、开启锁评（`setArticleModerationClosed({ closed: true })`）、管理员删帖（`moderateDeleteArticle`）与管理员删评（`moderateDeleteComment`）必须传入非空 `reason`**。
2. **语音频道与 1v1 音视频通话（`client.rtc` / `client.cmch`）**：
   - **未进房大厅态**：进社群时批量查一次 `client.rtc.batchRoomSummary(voiceChannelIds)`，停留期间听 `client.cmty.on("voice:stateChanged", …)` 实时更新在麦人数与活跃头像。
   - **进房与多厂商适配**：按 `rtcSig` 返回的 `channelType` 动态路由至 TRTC / Agora / Zego 媒体适配器，不硬编码单一厂商；页面刷新后通过 `client.rtc.pending()` 恢复未结束通话；`NET_CALL` 消息必须由 `parseCallRecord` 专门格式化为通话状态/时长，避免落入 `[消息]` 兜底；通话铃声使用独立音效资产（`misto-call-*.wav`），不与普通消息提示音混用。
3. **AI 能力（`client.ai`）与跨频道快照隔离**：
   - 统一对接 `chatReply`、`summarizeChannel`、`chatToPost`、`digestPost`、`polishPost`、`bootstrapUniverse` 及 `getPersona` / `getMyMemory` / `clearMyMemory`，受 `NEXT_PUBLIC_ENABLE_AI` 构建开关控制，关闭时优雅隐藏入口。
   - **频道上下文防串台**：唤起「聊天转干货」或「AI 总结」时，必须在点击瞬间经 [aiChannelContext.ts](../src/features/ai/aiChannelContext.ts) 校验 `channelMessagesOwnerIdAtom === activeChannelId`（过滤图片、已撤回与发送失败消息）并冻结目标 `channelId`、`channelName` 与消息轮次快照传入请求，禁止在异步浮层中延迟读取实时全局消息原子。
4. **举报、请求取消与设备安全**：
   - 举报提交等用户可中途关闭弹窗的慢操作，必须传入 `RequestOptions { signal: abortController.signal, timeoutMs }`，关闭弹窗即真正中断在途 RPC。
   - 账号安全区对接 `complaint.listMyComplaints`（我的举报记录）与登录设备会话管理。

---

## 8. 依赖升级、构建与部署交付检查清单

1. **`1.1.5` 同版本覆盖更新**：
   - 上线前 `@astro/sdk` 与 `@astro/proto` 固定版本号 `1.1.5`。从云效私服或本地联调包更新后，必须同步刷新 `pnpm-lock.yaml` 对应条目的 `integrity`（切勿顺带全量升级无关依赖锁版本），**开发期严禁执行 SDK/Proto 远端发版脚本**。
2. **Next.js 构建目录隔离**：
   - 执行 `pnpm build`（静态导出 `out/`）前必须确保后台 `next dev` 已停止并清理 `.next out`，构建完重启 `next dev` 前同样先清理 `.next`，防止开发态与静态导出产物互相污染 manifest。
3. **静态站点缓存策略与 Service Worker 边界**：
   - Caddy / Nginx 托管 `out/` 时，`/_next/static/*` 可配置 `immutable` 长缓存，但 **`/index.html` 与默认回退路由必须配置 `Cache-Control: no-cache`**，同时部署时原子替换目录清理陈旧 chunks，防止浏览器驻留旧版 HTML/JS 导致开启通讯/附件加密后图片渲染走旧路径裂图。
   - `public/sw.js` 仅缓存预置固定静态资产（图标、音效、封面）与去签名 query 的多媒体文件（`oss.*` 及图片/音频扩展名）；**禁止**对同源 HTML 文档导航、`/_next/*` 脚本块或 `/api/nav/*` 反代接口调用 `event.respondWith(... || Response.error())`，避免刷新中断时触发浏览器 `FetchEvent resulted in a network error response`。
4. **合并前必跑门禁**：
   ```bash
   corepack pnpm run i18n:check   # zh-CN / en / ja 三语键集合严格对齐
   corepack pnpm run typecheck    # tsc --noEmit 零错误
   corepack pnpm run lint         # eslint --max-warnings=0 零警告
   corepack pnpm run test         # vitest 全量单测通过
   corepack pnpm run build        # Next.js 静态导出成功
   ```
