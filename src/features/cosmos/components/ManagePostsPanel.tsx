"use client";
/** 万人社群级帖子治理面板：按频道服务端游标分页拉取、未开放对外预览/精华/置顶筛选、搜索与对外预览治理操作。 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useAtom, useSetAtom } from "jotai";
import { FileText, RefreshCw, Search, X } from "lucide-react";
import { Button } from "@/shared/ui/Button";
import { SegmentedControl } from "@/shared/ui/SegmentedControl";
import { useMistoSdk } from "@/adapters/sdk/MistoSdkProvider";
import { createRequestId } from "@/adapters/sdk/mistoBridge";
import { formatShortTime, resolveUserNames } from "@/adapters/sdk/mistoSdkSync";
import type { CosmosChannel } from "@/features/cosmos/permissions";
import {
  forumPostsAtom,
  toastAtom,
  type ForumPost,
} from "@/features/cosmos/model/mistoStore";

interface ManagePostsPanelProps {
  channels: CosmosChannel[];
  activeChannelId: string;
}

type PostModFilter = "all" | "pending" | "pinned" | "essence";

export function ManagePostsPanel({ channels, activeChannelId }: ManagePostsPanelProps) {
  const { client } = useMistoSdk();
  const [globalPosts, setGlobalPosts] = useAtom(forumPostsAtom);
  const setToast = useSetAtom(toastAtom);

  const articleChannels = useMemo(
    () => channels.filter((c) => c.channelType !== "voice" && c.articleEnabled),
    [channels],
  );
  const candidateChannels = useMemo(
    () =>
      articleChannels.length > 0
        ? articleChannels
        : channels.filter((c) => c.channelType !== "voice"),
    [articleChannels, channels],
  );

  const [selectedChId, setSelectedChId] = useState<string>(
    articleChannels[0]?.id ?? "all",
  );
  const [filter, setFilter] = useState<PostModFilter>("all");
  const [keyword, setKeyword] = useState("");

  const [items, setItems] = useState<ForumPost[]>(globalPosts);
  const [nextCursor, setNextCursor] = useState<string>("");
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  const fetchChannelPage = useCallback(
    async (chId: string, cursor?: string, append = false) => {
      if (!client) {
        setItems(globalPosts);
        setHasMore(false);
        setNextCursor("");
        return;
      }
      if (append) setLoadingMore(true);
      else setLoading(true);

      try {
        if (chId === "all") {
          const targets = candidateChannels.slice(0, 12);
          const results = await Promise.allSettled(
            targets.map(async (ch) => {
              const page = await client.cmch.listArticles(ch.id, { limit: 20 });
              return { ch, items: page.items ?? [] };
            }),
          );
          const rawPairs: Array<{ ch: CosmosChannel; raw: Awaited<ReturnType<typeof client.cmch.listArticles>>["items"][number] }> = [];
          for (const r of results) {
            if (r.status === "fulfilled") {
              for (const raw of r.value.items) {
                rawPairs.push({ ch: r.value.ch, raw });
              }
            }
          }
          const authorIds = Array.from(new Set(rawPairs.map((p) => p.raw.authorId).filter(Boolean)));
          const nameMap =
            authorIds.length > 0 ? await resolveUserNames(client, authorIds) : new Map<string, string>();
          const mapped: ForumPost[] = rawPairs
            .sort((a, b) => (b.raw.createdAt ?? 0) - (a.raw.createdAt ?? 0))
            .map(({ ch, raw }) => ({
              id: raw.articleId,
              channelId: ch.id,
              channelName: ch.name,
              version: raw.version,
              contentVersion: raw.contentVersion,
              tag: raw.tags?.[0] || ch.name,
              tags: raw.tags ?? [],
              title: raw.title,
              author: nameMap.get(raw.authorId) || raw.authorId,
              authorId: raw.authorId,
              time: formatShortTime(raw.createdAt),
              aiSummary: raw.excerpt || "",
              body: raw.excerpt || "",
              pinned: Boolean(raw.pinned),
              essence: Boolean(raw.featured),
              locked: Boolean(raw.moderatorClosed || raw.authorClosed),
              previewable: Boolean(raw.previewable),
              previewApproved: Boolean(raw.previewApproved),
              likes: raw.reactionCount ?? 0,
              commentCount: raw.commentCount ?? 0,
              reactedByMe: Boolean(raw.reactedByMe),
              bookmarkedByMe: Boolean(raw.bookmarkedByMe),
              comments: [],
            }));
          setItems(mapped);
          setHasMore(false);
          setNextCursor("");
        } else {
          const ch = channels.find((c) => c.id === chId);
          const page = await client.cmch.listArticles(chId, {
            cursor: cursor || undefined,
            limit: 20,
          });
          const rawItems = page.items ?? [];
          const authorIds = Array.from(new Set(rawItems.map((a) => a.authorId).filter(Boolean)));
          const nameMap =
            authorIds.length > 0 ? await resolveUserNames(client, authorIds) : new Map<string, string>();
          const mapped: ForumPost[] = rawItems.map((raw) => ({
            id: raw.articleId,
            channelId: chId,
            channelName: ch?.name,
            version: raw.version,
            contentVersion: raw.contentVersion,
            tag: raw.tags?.[0] || ch?.name || "干货帖",
            tags: raw.tags ?? [],
            title: raw.title,
            author: nameMap.get(raw.authorId) || raw.authorId,
            authorId: raw.authorId,
            time: formatShortTime(raw.createdAt),
            aiSummary: raw.excerpt || "",
            body: raw.excerpt || "",
            pinned: Boolean(raw.pinned),
            essence: Boolean(raw.featured),
            locked: Boolean(raw.moderatorClosed || raw.authorClosed),
            previewable: Boolean(raw.previewable),
            previewApproved: Boolean(raw.previewApproved),
            likes: raw.reactionCount ?? 0,
            commentCount: raw.commentCount ?? 0,
            reactedByMe: Boolean(raw.reactedByMe),
            bookmarkedByMe: Boolean(raw.bookmarkedByMe),
            comments: [],
          }));
          setItems((prev) => {
            if (!append) return mapped;
            const seen = new Set(prev.map((x) => x.id));
            return [...prev, ...mapped.filter((x) => !seen.has(x.id))];
          });
          setNextCursor(page.nextCursor || "");
          setHasMore(Boolean(page.hasMore && page.nextCursor));
        }
      } catch (err) {
        setToast(err instanceof Error ? `拉取帖子失败：${err.message}` : "拉取帖子列表失败");
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [candidateChannels, channels, client, globalPosts, setToast],
  );

  useEffect(() => {
    void fetchChannelPage(selectedChId);
  }, [selectedChId, fetchChannelPage]);

  const visibleItems = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return items.filter((p) => {
      if (filter === "pending" && !(p.previewable && !p.previewApproved)) return false;
      if (filter === "pinned" && !p.pinned) return false;
      if (filter === "essence" && !p.essence) return false;
      if (q && !p.title.toLowerCase().includes(q) && !p.author.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [filter, items, keyword]);

  const pendingCount = useMemo(
    () => items.filter((p) => p.previewable && !p.previewApproved).length,
    [items],
  );

  function syncPatch(postId: string, updater: (item: ForumPost) => ForumPost) {
    setItems((prev) => prev.map((it) => (it.id === postId ? updater(it) : it)));
    setGlobalPosts((prev) => prev.map((it) => (it.id === postId ? updater(it) : it)));
  }

  function syncRemove(postId: string) {
    setItems((prev) => prev.filter((it) => it.id !== postId));
    setGlobalPosts((prev) => prev.filter((it) => it.id !== postId));
  }

  async function runModAction(
    p: ForumPost,
    kind: "approve" | "pinned" | "essence" | "locked" | "delete",
  ) {
    const chId = p.channelId || activeChannelId;
    if (!client || !chId) return;
    try {
      if (kind === "approve") {
        const next = !p.previewApproved;
        const res = next
          ? await client.cmch.approveArticlePreview(chId, {
              articleId: p.id,
              requestId: createRequestId("apv"),
              expectedVersion: p.version ?? 1,
              expectedContentVersion: p.contentVersion ?? 1,
            })
          : await client.cmch.revokeArticlePreviewApproval(chId, {
              articleId: p.id,
              requestId: createRequestId("rvk"),
              expectedVersion: p.version ?? 1,
              reason: "管理员复核撤销对外预览",
            });
        syncPatch(p.id, (item) => ({
          ...item,
          version: res.version,
          contentVersion: res.contentVersion,
          previewable: res.previewable,
          previewApproved: res.previewApproved,
        }));
        setToast(
          res.previewApproved ? "已开放对外预览" : "已关闭对外预览（仅群内可见）",
        );
      } else if (kind === "pinned") {
        const res = await client.cmch.setArticlePinned(chId, {
          articleId: p.id,
          requestId: createRequestId("pin"),
          expectedVersion: p.version ?? 1,
          selected: !p.pinned,
        });
        syncPatch(p.id, (item) => ({ ...item, pinned: res.pinned, version: res.version }));
        setToast(res.pinned ? "已置顶" : "已取消置顶");
      } else if (kind === "essence") {
        const res = await client.cmch.setArticleFeatured(chId, {
          articleId: p.id,
          requestId: createRequestId("feat"),
          expectedVersion: p.version ?? 1,
          selected: !p.essence,
        });
        syncPatch(p.id, (item) => ({ ...item, essence: res.featured, version: res.version }));
        setToast(res.featured ? "已设为精华" : "已取消精华");
      } else if (kind === "locked") {
        const nextClosed = !p.locked;
        const res = await client.cmch.setArticleModerationClosed(chId, {
          articleId: p.id,
          requestId: createRequestId("lock"),
          expectedVersion: p.version ?? 1,
          closed: nextClosed,
          ...(nextClosed ? { reason: "管理员开启评论锁定" } : {}),
        });
        syncPatch(p.id, (item) => ({
          ...item,
          locked: res.moderatorClosed || res.authorClosed,
          version: res.version,
        }));
        setToast(res.moderatorClosed ? "已锁定评论" : "已解除锁评");
      } else {
        await client.cmch.moderateDeleteArticle(chId, {
          articleId: p.id,
          requestId: createRequestId("del_art"),
          expectedVersion: p.version ?? 1,
          reason: "违反社群干货区治理规范",
        });
        syncRemove(p.id);
        setToast("已删除帖子");
      }
    } catch (err) {
      setToast(err instanceof Error ? `操作失败：${err.message}` : "操作失败");
    }
  }

  return (
    <div className="space-y-3.5">
      {/* 频道切换 + 搜索 + 刷新 */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <select
          value={selectedChId}
          onChange={(e) => setSelectedChId(e.target.value)}
          className="h-9 rounded-[10px] border border-[var(--e-border)] bg-[var(--e-surface-soft)] px-2.5 text-[12.5px] text-[var(--e-text)] sm:w-[176px]"
        >
          <option value="all">全部帖子频道</option>
          {candidateChannels.map((ch) => (
            <option key={ch.id} value={ch.id}>
              #{ch.name}
            </option>
          ))}
        </select>

        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--e-text-3)]" />
          <input
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder="筛选标题或作者…"
            className="h-9 w-full rounded-[10px] border border-[var(--e-border)] bg-[var(--e-surface-soft)] pr-8 pl-8.5 text-[12.5px] text-[var(--e-text)] placeholder:text-[var(--e-text-3)] focus:border-[var(--e-accent)] focus:outline-none"
          />
          {keyword && (
            <button
              type="button"
              onClick={() => setKeyword("")}
              aria-label="清空筛选"
              className="absolute top-1/2 right-2.5 -translate-y-1/2 cursor-pointer text-[var(--e-text-3)] hover:text-[var(--e-text)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <Button
          variant="ghost"
          size="sm"
          disabled={loading}
          onClick={() => void fetchChannelPage(selectedChId)}
          aria-label="刷新帖子列表"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          刷新
        </Button>
      </div>

      {/* 状态筛选 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SegmentedControl
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: `全部 (${items.length})` },
            {
              value: "pending",
              label:
                pendingCount > 0 ? `未开放对外预览 (${pendingCount})` : "未开放对外预览",
            },
            { value: "pinned", label: "置顶" },
            { value: "essence", label: "精华" },
          ]}
        />
      </div>

      {/* 帖子治理卡片列表 */}
      <div className="space-y-2">
        {loading && items.length === 0 ? (
          <div className="rounded-[12px] border border-[var(--e-border)] bg-[var(--e-surface-solid)] p-8 text-center text-[12.5px] text-[var(--e-text-3)]">
            正在拉取帖子列表…
          </div>
        ) : visibleItems.length === 0 ? (
          <div className="rounded-[12px] border border-[var(--e-border)] bg-[var(--e-surface-solid)] p-8 text-center text-[12.5px] text-[var(--e-text-3)]">
            <FileText className="mx-auto mb-2 h-5 w-5 opacity-50" />
            当前筛选下没有帖子
          </div>
        ) : (
          visibleItems.map((p) => (
            <div
              key={p.id}
              className="rounded-[12px] border border-[var(--e-border)] bg-[var(--e-surface-solid)] p-3"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[13px] font-semibold text-[var(--e-text)]">{p.title}</span>
                  {p.previewApproved ? (
                    <span className="rounded bg-[var(--e-success-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--e-success)]">
                      已开放对外预览
                    </span>
                  ) : (
                    <span className="rounded bg-[var(--e-surface-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--e-text-3)]">
                      未开放对外预览 / 仅群内可见
                    </span>
                  )}
                  {p.pinned && (
                    <span className="rounded bg-[var(--e-accent-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--e-accent)]">
                      置顶
                    </span>
                  )}
                  {p.essence && (
                    <span className="rounded bg-[var(--e-ai-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--e-ai)]">
                      精华
                    </span>
                  )}
                </div>
                <div className="mt-0.5 text-[11.5px] text-[var(--e-text-3)]">
                  {p.author}
                  {p.channelName ? ` · #${p.channelName}` : ""} · {p.commentCount ?? p.comments.length} 评
                  {p.time ? ` · ${p.time}` : ""}
                </div>
              </div>

              <div className="mt-2.5 flex flex-wrap items-center justify-end gap-1.5 border-t border-[var(--e-border-subtle)] pt-2">
                <Button
                  variant={p.previewApproved ? "soft" : "primary"}
                  size="sm"
                  onClick={() => void runModAction(p, "approve")}
                >
                  {p.previewApproved ? "关闭对外预览" : "开放对外预览"}
                </Button>
                <Button
                  variant={p.pinned ? "soft" : "ghost"}
                  size="sm"
                  onClick={() => void runModAction(p, "pinned")}
                >
                  置顶
                </Button>
                <Button
                  variant={p.essence ? "soft" : "ghost"}
                  size="sm"
                  onClick={() => void runModAction(p, "essence")}
                >
                  精华
                </Button>
                <Button
                  variant={p.locked ? "soft" : "ghost"}
                  size="sm"
                  onClick={() => void runModAction(p, "locked")}
                >
                  锁评
                </Button>
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => void runModAction(p, "delete")}
                >
                  删除
                </Button>
              </div>
            </div>
          ))
        )}
      </div>

      {/* 服务端游标加载更多（单频道模式） */}
      {hasMore && selectedChId !== "all" && (
        <div className="flex justify-center pt-1">
          <Button
            variant="soft"
            size="sm"
            disabled={loadingMore}
            onClick={() => void fetchChannelPage(selectedChId, nextCursor, true)}
          >
            {loadingMore ? "加载中…" : "加载更多帖子"}
          </Button>
        </div>
      )}
    </div>
  );
}
