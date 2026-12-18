# Misto

> [简体中文](./README.md) | **English**

Misto is a reference project for [AstroIM](https://github.com/astro-im): a Web client for interest communities, built with the public SDK [`astroim-sdk`](https://github.com/astro-im/astroim-sdk). It covers community channels, direct messages, long-form posts, and live voice.

> **Website**：[https://astro-talk.org/](https://astro-talk.org/) · **中文官网**：[https://cn.astro-talk.org/](https://cn.astro-talk.org/) · **Live demo**：[https://misto.astro.codepixel.top/](https://misto.astro.codepixel.top/)  
> **SDK**：[astro-im/astroim-sdk](https://github.com/astro-im/astroim-sdk) · **Architecture playbook**：[im-architecture-playbook](https://github.com/astro-im/im-architecture-playbook)

---

## What it connects

| Capability | Where it shows up in Misto |
| :--- | :--- |
| Login, connection, and session recovery | `@astro/sdk` adapter, one connection, live message events |
| Communities, channels, and unread state | Discovery, channel groups, paged history, local cache |
| Direct messages and contacts | Friend requests, presence, DM privacy, block list |
| Rich media | Optimistic image send and retry, replies, translation, recall, search |
| Real-time audio and video | Voice rooms and 1:1 calls. TRTC by default; Agora or Zego by admin config |
| Notifications | In-app toasts, browser notifications, local sounds, PWA |

Stack: Next.js 15, React 19, TypeScript, Tailwind CSS 4, Jotai, `@astro/sdk`, TRTC.

---

## Features

### Communities

Public or private. The directory supports discovery and search, and public communities can be previewed as a guest. Invite links land directly in a community, and joins can require approval. Roles are owner, admin, custom roles, and member, with mute, kick, ban, role assignment, and ownership transfer.

### Channels

Channels fold into groups. Unread counts are per channel. Messages arrive live, older history is paged, and a local cache makes the open screen immediate. Member cards are available from the channel.

### Posts

Long-form posts use a visual Markdown editor with formatting, images, and preview. A post can be pinned, featured, comment-locked, or held for review, and it has comments. Saves live in one list, and the reader can jump back to the original post.

### Voice and calls

Voice rooms support join, leave, a speaking indicator, microphone switch, and admin mute. 1:1 calls are live audio and video. The RTC provider defaults to TRTC and can be switched to Agora or Zego in the admin configuration.

### Direct messages

Friend requests can be received, sent, and withdrawn. Presence is pushed live. Messages from non-friends follow a separate privacy switch. Block and report are included.

### Notifications

Foreground alerts use an in-app toast. Background alerts use a browser notification that opens the conversation. Three local sounds are included. Mobile uses the PWA layout.

---

## Demo and contact

The demo runs in desktop and mobile browsers: [https://misto.astro.codepixel.top/](https://misto.astro.codepixel.top/)

A local run needs an AstroIM app ID and Web client secret. Scan the AstroIM WeChat code and note `Misto`, email `contact@astro-talk.org`, or open an issue on this repository.

<p align="left">
  <img src="./docs/wechat-contact.jpg" width="240" alt="AstroIM WeChat QR code" />
</p>

- Website: [https://astro-talk.org/](https://astro-talk.org/)
- 中文官网: [https://cn.astro-talk.org/](https://cn.astro-talk.org/)
- Telegram: [@AstCloud](https://t.me/AstCloud)
- Support: `support@astro-talk.org`

---

## Quick start

Requirements: Node.js `>= 20` (v22 recommended), pnpm `9.12.2`.

```bash
corepack pnpm install
cp .env.example .env.local
corepack pnpm dev
```

The dev server defaults to [http://localhost:3010](http://localhost:3010). `.env.local` is gitignored. Do not commit real secrets. Restart the dev server after changing environment variables.

| Variable | Required | Notes |
| :--- | :---: | :--- |
| `NEXT_PUBLIC_ASTRO_ENVIRONMENT` | Yes | `test` or `prod` |
| `NEXT_PUBLIC_IM_APP_ID` | Yes | AstroIM app ID |
| `NEXT_PUBLIC_IM_CLIENT_SECRET` | Yes | AstroIM Web client secret |
| `NEXT_PUBLIC_IM_NAV_HTTP_URLS` | Yes | HTTP navigation URLs, comma-separated |
| `NEXT_PUBLIC_IM_NAV_WS_URLS` | Yes | WebSocket navigation URLs, comma-separated |
| `NEXT_PUBLIC_IM_SERVER_URL` | No | Direct gateway. Skips navigation when set |
| `NEXT_PUBLIC_IM_ALLOW_INSECURE_TRANSPORT` | No | Allow non-TLS transport. Default `false` |
| `NEXT_PUBLIC_ENABLE_PUBLIC_VOICE` | No | Voice-room entry. Default `true` |
| `NEXT_PUBLIC_ENABLE_AI` | No | AI assist entry. Default `true` |
| `NEXT_PUBLIC_ENABLE_OAUTH` | No | Third-party login entry. Default `false` |
| `NEXT_PUBLIC_ENABLE_GOOGLE_LOGIN` | No | Google login. Default `false` |

```bash
corepack pnpm build    # static export to out/
corepack pnpm start    # preview the build
corepack pnpm typecheck && corepack pnpm lint && corepack pnpm test
```

---

## Layout

```text
misto/
├── src/
│   ├── app/                 # /, /login, /invite
│   ├── adapters/sdk/        # @astro/sdk connection, events, and app bridge
│   ├── features/
│   │   ├── shell/           # Frame, DMs, contacts, notifications, settings
│   │   ├── cosmos/          # Directory, channels, and roles
│   │   ├── forum/           # Posts and the Markdown editor
│   │   ├── voice/           # Voice rooms and 1:1 calls
│   │   ├── safety/          # Reports
│   │   └── pwa/             # Service worker and PWA
│   └── shared/              # UI, i18n, sounds, state
├── public/
└── vendor/                  # Local @astro/sdk and @astro/proto
```
