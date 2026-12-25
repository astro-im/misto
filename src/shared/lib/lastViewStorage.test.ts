/** 主壳浏览位置持久化与刷新恢复规则单测。 */
import { describe, expect, it } from "vitest";
import {
  clearLastShellView,
  readLastShellView,
  resolveInitialShellView,
  writeLastShellView,
} from "./lastViewStorage";

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
  };
}

describe("lastViewStorage", () => {
  it("reads, writes, and clears per-user shell view state", () => {
    const storage = createMemoryStorage();
    expect(readLastShellView("u_1", storage)).toBeNull();

    writeLastShellView(
      "u_1",
      {
        hubOpen: false,
        cosmosKey: "cmty_drama",
        spaceTab: "forum",
        channelId: "ch_posts",
      },
      storage,
    );

    expect(readLastShellView("u_1", storage)).toEqual({
      hubOpen: false,
      cosmosKey: "cmty_drama",
      spaceTab: "forum",
      channelId: "ch_posts",
    });
    expect(readLastShellView("u_2", storage)).toBeNull();

    clearLastShellView("u_1", storage);
    expect(readLastShellView("u_1", storage)).toBeNull();
  });

  it("lands on hub (homepage) on first login when no persisted state exists", () => {
    const cosmos = [
      { key: "cmty_first", joined: true },
      { key: "cmty_second", joined: true },
    ];

    expect(
      resolveInitialShellView({
        cosmos,
        persisted: null,
      }),
    ).toEqual({
      coldStart: false,
      hubOpen: true,
      cosmosKey: "",
      spaceTab: "channel",
      channelId: "",
    });
  });

  it("stays on hub when refreshed from hub and preserves still-joined current cosmos badge", () => {
    const cosmos = [
      { key: "cmty_first", joined: true },
      { key: "cmty_second", joined: true },
    ];

    expect(
      resolveInitialShellView({
        cosmos,
        persisted: {
          hubOpen: true,
          cosmosKey: "cmty_second",
          spaceTab: "brief",
          channelId: "ch_2",
        },
      }),
    ).toEqual({
      coldStart: false,
      hubOpen: true,
      cosmosKey: "cmty_second",
      spaceTab: "brief",
      channelId: "ch_2",
    });
  });

  it("restores the exact last community, tab, and channel instead of jumping to first joined", () => {
    const cosmos = [
      { key: "cmty_tonghaohui", joined: true },
      { key: "cmty_game", joined: true },
      { key: "cmty_photo", joined: false },
    ];

    expect(
      resolveInitialShellView({
        cosmos,
        persisted: {
          hubOpen: false,
          cosmosKey: "cmty_game",
          spaceTab: "forum",
          channelId: "ch_game_talk",
        },
      }),
    ).toEqual({
      coldStart: false,
      hubOpen: false,
      cosmosKey: "cmty_game",
      spaceTab: "forum",
      channelId: "ch_game_talk",
    });
  });

  it("falls back to hub rather than first joined community if previous community was dissolved or left", () => {
    const cosmos = [
      { key: "cmty_tonghaohui", joined: true },
      { key: "cmty_other", joined: true },
    ];

    expect(
      resolveInitialShellView({
        cosmos,
        persisted: {
          hubOpen: false,
          cosmosKey: "cmty_deleted",
          spaceTab: "channel",
          channelId: "ch_old",
        },
      }),
    ).toEqual({
      coldStart: false,
      hubOpen: true,
      cosmosKey: "",
      spaceTab: "channel",
      channelId: "",
    });
  });

  it("enters cold start mode when user has zero joined communities", () => {
    const cosmos = [{ key: "cmty_public", joined: false }];

    expect(
      resolveInitialShellView({
        cosmos,
        persisted: {
          hubOpen: true,
          cosmosKey: "",
          spaceTab: "channel",
          channelId: "",
        },
      }),
    ).toEqual({
      coldStart: true,
      hubOpen: false,
      cosmosKey: "",
      spaceTab: "channel",
      channelId: "",
    });
  });

  it("prioritizes ?cosmos=<id> deep link over persisted hub state", () => {
    const cosmos = [
      { key: "cmty_tonghaohui", joined: true },
      { key: "cmty_invited", joined: true },
    ];

    expect(
      resolveInitialShellView({
        cosmos,
        persisted: {
          hubOpen: true,
          cosmosKey: "cmty_tonghaohui",
          spaceTab: "forum",
          channelId: "ch_1",
        },
        deepLinkCosmosKey: "cmty_invited",
      }),
    ).toEqual({
      coldStart: false,
      hubOpen: false,
      cosmosKey: "cmty_invited",
      spaceTab: "channel",
      channelId: "",
    });
  });

  it("downgrades voice tab to channel when public voice feature flag is disabled", () => {
    const cosmos = [{ key: "cmty_game", joined: true }];

    expect(
      resolveInitialShellView({
        cosmos,
        persisted: {
          hubOpen: false,
          cosmosKey: "cmty_game",
          spaceTab: "voice",
          channelId: "ch_voice",
        },
        enablePublicVoice: false,
      }),
    ).toEqual({
      coldStart: false,
      hubOpen: false,
      cosmosKey: "cmty_game",
      spaceTab: "channel",
      channelId: "ch_voice",
    });
  });
});
