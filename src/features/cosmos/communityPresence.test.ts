import { describe, expect, it, vi } from "vitest";
import {
  createCommunityMemberChangeDebouncer,
  mapCmtyMemberToCosmosMember,
  partitionMembersByPresence,
  type RawCommunityMemberRow,
} from "./communityPresence";

describe("communityPresence", () => {
  it("maps CmtyMember isOnline and prefers real profile nickname over userId placeholder", () => {
    const rawOnline: RawCommunityMemberRow = {
      userId: "623YU039",
      nickname: "623YU039",
      role: 2,
      roles: [{ code: "cmty_owner", name: "星主", channelIds: [] }],
      isOnline: true,
    };
    const rawOffline: RawCommunityMemberRow = {
      userId: "GU7F9TZQ",
      nickname: "旧车站的钟",
      role: 0,
      roles: [{ code: "cmty_member", name: "成员", channelIds: [] }],
      isOnline: false,
    };

    const mappedOnline = mapCmtyMemberToCosmosMember(rawOnline, {
      nickname: "星海领航员",
      avatar: "https://cdn.example.com/a.png",
    });
    const mappedOffline = mapCmtyMemberToCosmosMember(rawOffline);

    expect(mappedOnline).toMatchObject({
      id: "623YU039",
      name: "星海领航员",
      avatar: "星",
      avatarUrl: "https://cdn.example.com/a.png",
      roleCode: "owner",
      roleName: "星主",
      online: true,
    });
    expect(mappedOffline).toMatchObject({
      id: "GU7F9TZQ",
      name: "旧车站的钟",
      roleCode: "member",
      online: false,
    });
  });

  it("partitions online and offline members while preserving server onlineFirst ordering", () => {
    const list = [
      { id: "u1", online: true },
      { id: "u2", online: false },
      { id: "u3", online: true },
      { id: "u4", online: undefined },
    ];
    const { online, offline } = partitionMembersByPresence(list);
    expect(online.map((m) => m.id)).toEqual(["u1", "u3"]);
    expect(offline.map((m) => m.id)).toEqual(["u2", "u4"]);
  });

  it("coalesces bursty member:changed events per community within 1s and cancels cleanly", () => {
    vi.useFakeTimers();
    try {
      const debouncer = createCommunityMemberChangeDebouncer(1000);
      const refreshA = vi.fn();
      const refreshB = vi.fn();

      debouncer.schedule("CMTY_A", refreshA);
      debouncer.schedule("CMTY_A", refreshA);
      debouncer.schedule("CMTY_B", refreshB);

      vi.advanceTimersByTime(500);
      expect(refreshA).not.toHaveBeenCalled();
      debouncer.cancel("CMTY_B");

      vi.advanceTimersByTime(500);
      expect(refreshA).toHaveBeenCalledTimes(1);
      expect(refreshB).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});
