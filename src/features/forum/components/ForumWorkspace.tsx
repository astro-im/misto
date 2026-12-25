"use client";
/** 干货区工作台：高密度列表、帖子详情、发帖弹窗与管理员治理操作。 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import {
  Bookmark,
  CheckCircle2,
  ChevronLeft,
  FileText,
  Flag,
  Heart,
  Loader2,
  Lock,
  MessageSquare,
  Pencil,
  Pin,
  Plus,
  Settings2,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";
import { featureFlags } from "@/shared/config/features";
import { Button } from "@/shared/ui/Button";
import { Dialog } from "@/shared/ui/Dialog";
import { SegmentedControl } from "@/shared/ui/SegmentedControl";
import { Switch } from "@/shared/ui/Switch";
import { hasPermission } from "@/features/cosmos/permissions";
import type { ReportTarget } from "@/features/safety/ReportDialog";
import { useMistoSdk } from "@/adapters/sdk/MistoSdkProvider";
import { createRequestId } from "@/adapters/sdk/mistoBridge";
import { formatShortTime, resolveUserNames } from "@/adapters/sdk/mistoSdkSync";
import { ArticleBodyRenderer } from "./ArticleBodyRenderer";
import { RichArticleEditor } from "./RichArticleEditor";
import { activeSpaceTabAtom } from "@/shared/state/appAtoms";
import { useMistoT } from "@/shared/i18n/messages";
import { BACK_PRIORITY, useBackLayer } from "@/shared/lib/backNavigation";
import {
  activeChannelIdAtom,
  activeCosmosKeyAtom,
  activeForumChannelIdAtom,
  activeForumPostIdAtom,
  channelsAtom,
  forumPostsAtom,
  forumReturnTabAtom,
  personaAtom,
  profileInfoAtom,
  rolesAtom,
  toastAtom,
  type ForumPost,
} from "@/features/cosmos/model/mistoStore";

type ForumFilter = string;

interface ForumWorkspaceProps {
  onOpenManagePosts: () => void;
  onReportPost: (target: ReportTarget) => void;
}

export function ForumWorkspace({ onOpenManagePosts, onReportPost }: ForumWorkspaceProps) {
  const t = useMistoT();
  const { client, user } = useMistoSdk();
  const activeChannelId = useAtomValue(activeChannelIdAtom);
  const activeCosmosKey = useAtomValue(activeCosmosKeyAtom);
  const channels = useAtomValue(channelsAtom);
  const [selectedChannelId, setSelectedChannelId] = useAtom(activeForumChannelIdAtom);
  const [activePostId, setActivePostId] = useAtom(activeForumPostIdAtom);
  // 帖子详情是干货区的一层：返回时先回列表，再返回才切走
  useBackLayer(Boolean(activePostId), () => setActivePostId(null), BACK_PRIORITY.detail);
  const [forumReturnTab, setForumReturnTab] = useAtom(forumReturnTabAtom);
  const setSpaceTab = useSetAtom(activeSpaceTabAtom);
  const [posts, setPosts] = useAtom(forumPostsAtom);
  const persona = useAtomValue(personaAtom);
  const roles = useAtomValue(rolesAtom);
  const profile = useAtomValue(profileInfoAtom);
  const setToast = useSetAtom(toastAtom);

  const [filter, setFilter] = useState<ForumFilter>("all");
  const [replyText, setReplyText] = useState("");
  const [replying, setReplying] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [likedIds, setLikedIds] = useState<Record<string, boolean>>({});
  const [bookmarkedIds, setBookmarkedIds] = useState<Record<string, boolean>>({});
  const [publishOpen, setPublishOpen] = useState(false);
  const [editPostOpen, setEditPostOpen] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editBody, setEditBody] = useState("");
  const [editTag, setEditTag] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [myCollectionPosts, setMyCollectionPosts] = useState<ForumPost[]>([]);
  const [myCollectionLoading, setMyCollectionLoading] = useState(false);
  const [standalonePost, setStandalonePost] = useState<ForumPost | null>(null);
  const loadedDetailIdRef = useRef<string | null>(null);
  const channelsRef = useRef(channels);
  channelsRef.current = channels;
  const [deleteConfirmPost, setDeleteConfirmPost] = useState<ForumPost | null>(null);

  const articleChannels = channels.filter((c) => c.articleEnabled);
  const textChannels = channels.filter((c) => c.channelType !== "voice");
  const [draftChannelId, setDraftChannelId] = useState<string>("");
  const [draftTag, setDraftTag] = useState<string>("");
  const [draftTitle, setDraftTitle] = useState("");
  const [draftBody, setDraftBody] = useState("");
  const [draftPreviewable, setDraftPreviewable] = useState(true);
  const [polishingDraft, setPolishingDraft] = useState(false);
  const [digestingPostId, setDigestingPostId] = useState<string | null>(null);

  const canManagePosts = hasPermission(persona, "manage_posts", roles);
  const allKnownPosts =
    filter === "my_posts" || filter === "my_bookmarks" ? myCollectionPosts : posts;
  const activePost = activePostId
    ? posts.find((p) => p.id === activePostId) ??
      myCollectionPosts.find((p) => p.id === activePostId) ??
      (standalonePost?.id === activePostId ? standalonePost : null)
    : null;

  // 切换到「我的帖子 / 我的收藏」时拉取服务端真实列表（listMyArticles / listMyBookmarks）
  useEffect(() => {
    if ((filter !== "my_posts" && filter !== "my_bookmarks") || !client) return;
    let cancelled = false;
    setMyCollectionLoading(true);
    const req =
      filter === "my_posts"
        ? client.cmch.listMyArticles({ communityId: activeCosmosKey || undefined, limit: 30 })
        : client.cmch.listMyBookmarks({ communityId: activeCosmosKey || undefined, limit: 30 });
    void req
      .then(async (page) => {
        if (cancelled) return;
        const rawItems = page.items ?? [];
        // listMyBookmarks 为服务端全局收藏列表，社群干货页内按当前社群频道集合过滤，避免跨社群串台
        const currentChannelIds = new Set(channels.map((c) => c.id));
        const items =
          filter === "my_bookmarks"
            ? rawItems.filter((a) => currentChannelIds.has(a.channelId))
            : rawItems;
        const authorIds = Array.from(new Set(items.map((a) => a.authorId).filter(Boolean)));
        const nameMap =
          authorIds.length > 0 ? await resolveUserNames(client, authorIds) : new Map<string, string>();
        if (cancelled) return;
        setMyCollectionPosts(
          items.map((a) => {
            const ch = channels.find((c) => c.id === a.channelId);
            return {
              id: a.articleId,
              channelId: a.channelId,
              channelName: ch?.name,
              version: a.version,
              contentVersion: a.contentVersion,
              tag: a.tags?.[0] || ch?.name || "干货帖",
              tags: a.tags ?? [],
              title: a.title,
              author: nameMap.get(a.authorId) || a.authorId,
              authorId: a.authorId,
              time: formatShortTime(a.createdAt),
              aiSummary: a.excerpt || "",
              body: a.excerpt || "",
              pinned: Boolean(a.pinned),
              essence: Boolean(a.featured),
              locked: Boolean(a.moderatorClosed || a.authorClosed),
              previewable: Boolean(a.previewable),
              previewApproved: Boolean(a.previewApproved),
              likes: a.reactionCount ?? 0,
              commentCount: a.commentCount ?? 0,
              reactedByMe: Boolean(a.reactedByMe),
              bookmarkedByMe: Boolean(a.bookmarkedByMe),
              comments: [],
            };
          }),
        );
      })
      .catch(() => {
        if (!cancelled) setMyCollectionPosts([]);
      })
      .finally(() => {
        if (!cancelled) setMyCollectionLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeCosmosKey, channels, client, filter]);

  const effectiveChannelId =
    selectedChannelId === "all" || articleChannels.some((c) => c.id === selectedChannelId)
      ? selectedChannelId
      : "all";

  const channelScopedPosts =
    effectiveChannelId === "all"
      ? allKnownPosts
      : allKnownPosts.filter((p) => p.channelId === effectiveChannelId);

  const dynamicTags = Array.from(
    new Set(
      posts
        .flatMap((p) => (p.tags && p.tags.length > 0 ? p.tags : p.tag ? [p.tag] : []))
        .filter(Boolean),
    ),
  ).slice(0, 6);

  const pendingReviewCount = posts.filter(
    (p) => p.previewable && !p.previewApproved,
  ).length;

  const visiblePosts = channelScopedPosts
    .filter((p) => {
      if (filter === "all" || filter === "my_posts" || filter === "my_bookmarks") return true;
      if (filter === "essence") return p.essence;
      if (filter === "pending_review") return Boolean(p.previewable && !p.previewApproved);
      return p.tag === filter || Boolean(p.tags?.includes(filter));
    })
    .slice()
    .sort((a, b) => Number(b.pinned) - Number(a.pinned));

  const openPostDetail = useCallback(
    async (post: ForumPost) => {
      setActivePostId(post.id);
      const chId = post.channelId || activeChannelId;
      if (!client || !chId) return;
      setDetailLoading(true);
      try {
        const [detailRes, commentsRes] = await Promise.allSettled([
          client.cmch.getArticle(chId, post.id),
          client.cmch.listComments(chId, { articleId: post.id, limit: 50 }),
        ]);

        const detail = detailRes.status === "fulfilled" ? detailRes.value : null;
        const commentItems =
          commentsRes.status === "fulfilled" ? commentsRes.value.items ?? [] : null;

        const userIds: string[] = [];
        if (detail?.authorId) userIds.push(detail.authorId);
        if (commentItems) {
          for (const c of commentItems) {
            if (c.authorId) userIds.push(c.authorId);
          }
        }
        const nameMap =
          userIds.length > 0 ? await resolveUserNames(client, userIds) : new Map<string, string>();

        const applyPatch = (p: ForumPost): ForumPost => {
          if (p.id !== post.id) return p;
          const nextComments = commentItems
            ? commentItems.map((c) => ({
                id: c.commentId,
                author: nameMap.get(c.authorId) || c.authorId,
                authorId: c.authorId,
                time: formatShortTime(c.createdAt),
                text: c.body,
              }))
            : p.comments;
          return {
            ...p,
            author: (detail?.authorId && nameMap.get(detail.authorId)) || p.author,
            body: detail?.body ?? p.body,
            version: detail?.version ?? p.version,
            contentVersion: detail?.contentVersion ?? p.contentVersion,
            pinned: detail ? Boolean(detail.pinned) : p.pinned,
            essence: detail ? Boolean(detail.featured) : p.essence,
            locked: detail ? Boolean(detail.moderatorClosed || detail.authorClosed) : p.locked,
            previewable: detail ? Boolean(detail.previewable) : p.previewable,
            previewApproved: detail ? Boolean(detail.previewApproved) : p.previewApproved,
            likes: detail?.reactionCount ?? p.likes,
            commentCount: Math.max(detail?.commentCount ?? p.commentCount ?? 0, nextComments.length),
            reactedByMe: detail ? Boolean(detail.reactedByMe) : p.reactedByMe,
            bookmarkedByMe: detail ? Boolean(detail.bookmarkedByMe) : p.bookmarkedByMe,
            comments: nextComments,
          };
        };

        setPosts((prev) => prev.map(applyPatch));
        setMyCollectionPosts((prev) => prev.map(applyPatch));
        setStandalonePost((prev) => (prev && prev.id === post.id ? applyPatch(prev) : prev));
      } finally {
        setDetailLoading(false);
      }
    },
    [activeChannelId, client, setActivePostId, setPosts],
  );

  // 从频道会话或「我的收藏」跨社群跳入时，自动定位并拉取完整正文与评论
  useEffect(() => {
    if (!activePostId) {
      loadedDetailIdRef.current = null;
      setStandalonePost(null);
      return;
    }
    if (loadedDetailIdRef.current === activePostId) return;

    const matched =
      posts.find((p) => p.id === activePostId) ??
      myCollectionPosts.find((p) => p.id === activePostId);
    if (matched) {
      loadedDetailIdRef.current = activePostId;
      void openPostDetail(matched);
      return;
    }

    // 跨社群跳转或列表尚未加载完成时，直接按 channelId + articleId 拉取原帖详情兜底
    const targetChannelId =
      selectedChannelId && selectedChannelId !== "all" ? selectedChannelId : "";
    if (!client || !targetChannelId) return;

    let cancelled = false;
    let finished = false;
    loadedDetailIdRef.current = activePostId;
    setDetailLoading(true);
    void (async () => {
      try {
        const [detail, commentsPage] = await Promise.all([
          client.cmch.getArticle(targetChannelId, activePostId),
          client.cmch
            .listComments(targetChannelId, { articleId: activePostId, limit: 50 })
            .catch(() => ({ items: [] })),
        ]);
        if (cancelled) return;
        const commentItems = commentsPage.items ?? [];
        const userIds = Array.from(
          new Set(
            [detail.authorId, ...commentItems.map((c) => c.authorId)].filter(Boolean),
          ),
        );
        const nameMap =
          userIds.length > 0 ? await resolveUserNames(client, userIds) : new Map<string, string>();
        if (cancelled) return;
        const ch = channelsRef.current.find((c) => c.id === detail.channelId);
        const resolved: ForumPost = {
          id: detail.articleId,
          channelId: detail.channelId || targetChannelId,
          channelName: ch?.name,
          version: detail.version,
          contentVersion: detail.contentVersion,
          tag: detail.tags?.[0] || ch?.name || "干货帖",
          tags: detail.tags ?? [],
          title: detail.title || "未命名干货帖",
          author: nameMap.get(detail.authorId) || detail.authorId,
          authorId: detail.authorId,
          time: formatShortTime(detail.createdAt),
          aiSummary: detail.excerpt || "",
          body: detail.body || detail.excerpt || "",
          pinned: Boolean(detail.pinned),
          essence: Boolean(detail.featured),
          locked: Boolean(detail.moderatorClosed || detail.authorClosed),
          previewable: Boolean(detail.previewable),
          previewApproved: Boolean(detail.previewApproved),
          likes: detail.reactionCount ?? 0,
          commentCount: Math.max(detail.commentCount ?? 0, commentItems.length),
          reactedByMe: Boolean(detail.reactedByMe),
          bookmarkedByMe: Boolean(detail.bookmarkedByMe),
          comments: commentItems.map((c) => ({
            id: c.commentId,
            author: nameMap.get(c.authorId) || c.authorId,
            authorId: c.authorId,
            time: formatShortTime(c.createdAt),
            text: c.body,
          })),
        };
        finished = true;
        setStandalonePost(resolved);
      } catch (err) {
        if (cancelled) return;
        finished = true;
        loadedDetailIdRef.current = null;
        setActivePostId(null);
        setToast(err instanceof Error ? `无法打开原帖：${err.message}` : "无法打开原帖，可能已被删除或无访问权限");
      } finally {
        if (!cancelled) setDetailLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      if (!finished && loadedDetailIdRef.current === activePostId) {
        loadedDetailIdRef.current = null;
      }
    };
  }, [
    activePostId,
    client,
    myCollectionPosts,
    openPostDetail,
    posts,
    selectedChannelId,
    setActivePostId,
    setToast,
  ]);

  async function togglePreviewApproval(post: ForumPost) {
    if (!canManagePosts) return;
    const chId = post.channelId || activeChannelId;
    const nextApproved = !post.previewApproved;
    if (client && chId) {
      try {
        const res = nextApproved
          ? await client.cmch.approveArticlePreview(chId, {
              articleId: post.id,
              requestId: createRequestId("apv"),
              expectedVersion: post.version ?? 1,
              expectedContentVersion: post.contentVersion ?? 1,
            })
          : await client.cmch.revokeArticlePreviewApproval(chId, {
              articleId: post.id,
              requestId: createRequestId("rvk"),
              expectedVersion: post.version ?? 1,
              reason: "管理员复核撤销对外预览",
            });
        setPosts((prev) =>
          prev.map((p) =>
            p.id === post.id
              ? {
                  ...p,
                  version: res.version,
                  contentVersion: res.contentVersion,
                  previewable: res.previewable,
                  previewApproved: res.previewApproved,
                }
              : p,
          ),
        );
        setToast(
          res.previewApproved
            ? "已开放该帖对外预览"
            : "已关闭对外预览（当前仅群内可见）",
        );
        return;
      } catch (err) {
        setToast(err instanceof Error ? `对外预览设置失败：${err.message}` : "对外预览设置失败");
        return;
      }
    }
    setPosts((prev) =>
      prev.map((p) => (p.id === post.id ? { ...p, previewApproved: nextApproved } : p)),
    );
    setToast(nextApproved ? "已开放该帖对外预览" : "已关闭对外预览（当前仅群内可见）");
  }

  async function toggleField(postId: string, field: "pinned" | "essence" | "locked", label: string) {
    if (!canManagePosts) return;
    const target = posts.find((p) => p.id === postId);
    if (!target) return;
    const nextValue = !target[field];
    const chId = target.channelId || activeChannelId;

    if (client && chId) {
      try {
        const requestId = createRequestId("mod");
        const expectedVersion = target.version ?? 1;
        let mutation: { version?: number } | undefined;
        if (field === "pinned") {
          mutation = await client.cmch.setArticlePinned(chId, {
            articleId: postId,
            requestId,
            expectedVersion,
            selected: nextValue,
          });
        } else if (field === "essence") {
          mutation = await client.cmch.setArticleFeatured(chId, {
            articleId: postId,
            requestId,
            expectedVersion,
            selected: nextValue,
          });
        } else {
          mutation = await client.cmch.setArticleModerationClosed(chId, {
            articleId: postId,
            requestId,
            expectedVersion,
            closed: nextValue,
            ...(nextValue ? { reason: "管理员开启评论锁定" } : {}),
          });
        }
        setPosts((prev) =>
          prev.map((p) =>
            p.id === postId
              ? { ...p, [field]: nextValue, version: mutation?.version ?? (p.version ?? 1) + 1 }
              : p,
          ),
        );
        setToast(`已更新帖子「${label}」状态`);
        return;
      } catch (err) {
        setToast(err instanceof Error ? `操作失败：${err.message}` : "帖子治理操作失败");
        return;
      }
    }

    setPosts((prev) =>
      prev.map((p) => (p.id === postId ? { ...p, [field]: nextValue } : p)),
    );
    setToast(`已更新帖子「${label}」状态`);
  }

  async function confirmDeletePost() {
    if (!deleteConfirmPost || !canManagePosts) return;
    const targetId = deleteConfirmPost.id;
    const chId = deleteConfirmPost.channelId || activeChannelId;
    if (client && chId) {
      try {
        await client.cmch.moderateDeleteArticle(chId, {
          articleId: targetId,
          requestId: createRequestId("del_art"),
          expectedVersion: deleteConfirmPost.version ?? 1,
          reason: "违反社群干货区治理规范",
        });
      } catch (err) {
        setToast(err instanceof Error ? `删帖失败：${err.message}` : "删帖失败");
        return;
      }
    }
    setPosts((prev) => prev.filter((p) => p.id !== targetId));
    if (activePostId === targetId) setActivePostId(null);
    setDeleteConfirmPost(null);
    setToast("帖子已删除");
  }

  async function toggleLike(postId: string) {
    const target = posts.find((p) => p.id === postId);
    if (!target) return;
    const alreadyLiked = Boolean(likedIds[postId] ?? target.reactedByMe);
    const nextSelected = !alreadyLiked;
    const chId = target.channelId || activeChannelId;

    if (client && chId) {
      try {
        const res = await client.cmch.setReaction(chId, {
          articleId: postId,
          requestId: createRequestId("react"),
          selected: nextSelected,
        });
        setLikedIds((prev) => ({ ...prev, [postId]: res.selected }));
        setPosts((prev) =>
          prev.map((p) =>
            p.id === postId ? { ...p, likes: res.reactionCount, reactedByMe: res.selected } : p,
          ),
        );
        return;
      } catch (err) {
        setToast(err instanceof Error ? `点赞失败：${err.message}` : "点赞失败");
        return;
      }
    }

    setLikedIds((prev) => ({ ...prev, [postId]: nextSelected }));
    setPosts((prev) =>
      prev.map((p) =>
        p.id === postId
          ? {
              ...p,
              reactedByMe: nextSelected,
              likes: Math.max(0, p.likes + (alreadyLiked ? -1 : 1)),
            }
          : p,
      ),
    );
  }

  async function toggleBookmark(postId: string) {
    const target = posts.find((p) => p.id === postId);
    if (!target) return;
    const alreadySaved = Boolean(bookmarkedIds[postId] ?? target.bookmarkedByMe);
    const nextSelected = !alreadySaved;
    const chId = target.channelId || activeChannelId;

    if (client && chId) {
      try {
        const res = await client.cmch.setBookmark(chId, {
          articleId: postId,
          requestId: createRequestId("bmk"),
          selected: nextSelected,
        });
        setBookmarkedIds((prev) => ({ ...prev, [postId]: res.selected }));
        setPosts((prev) =>
          prev.map((p) => (p.id === postId ? { ...p, bookmarkedByMe: res.selected } : p)),
        );
        setToast(res.selected ? "已收藏该帖子" : "已取消收藏");
        return;
      } catch (err) {
        setToast(err instanceof Error ? `收藏失败：${err.message}` : "收藏操作失败");
        return;
      }
    }

    setBookmarkedIds((prev) => ({ ...prev, [postId]: nextSelected }));
    setPosts((prev) =>
      prev.map((p) => (p.id === postId ? { ...p, bookmarkedByMe: nextSelected } : p)),
    );
    setToast(nextSelected ? "已收藏该帖子" : "已取消收藏");
  }

  async function submitReply() {
    if (!activePost || activePost.locked || replying) return;
    const text = replyText.trim();
    if (!text) return;
    const chId = activePost.channelId || activeChannelId;
    let commentId = `c_${Date.now()}`;
    setReplying(true);
    try {
      if (client && chId) {
        const created = await client.cmch.createComment(chId, {
          articleId: activePost.id,
          requestId: createRequestId("cmt"),
          body: text,
        });
        commentId = created.commentId;
      }
      const myName = user?.nickname || profile.name || "我";
      setPosts((prev) =>
        prev.map((p) =>
          p.id === activePost.id
            ? {
                ...p,
                commentCount: Math.max(p.commentCount ?? 0, p.comments.length) + 1,
                comments: [
                  ...p.comments,
                  {
                    id: commentId,
                    author: myName,
                    authorId: user?.userId,
                    time: "刚刚",
                    text,
                  },
                ],
              }
            : p,
        ),
      );
      setReplyText("");
      setToast("评论已发布");
    } catch (err) {
      setToast(err instanceof Error ? `评论失败：${err.message}` : "发布评论失败");
    } finally {
      setReplying(false);
    }
  }

  async function deleteComment(postId: string, commentId: string, authorId?: string) {
    const isMyComment = Boolean(user?.userId && authorId === user.userId);
    if (!canManagePosts && !isMyComment) return;
    const target = posts.find((p) => p.id === postId);
    const chId = target?.channelId || activeChannelId;
    if (client && chId) {
      try {
        if (isMyComment && !canManagePosts) {
          await client.cmch.deleteComment(chId, {
            articleId: postId,
            commentId,
            requestId: createRequestId("del_cmt"),
          });
        } else {
          await client.cmch.moderateDeleteComment(chId, {
            articleId: postId,
            commentId,
            requestId: createRequestId("del_cmt"),
            reason: "违反社群评论互动规范",
          });
        }
      } catch (err) {
        setToast(err instanceof Error ? `删评失败：${err.message}` : "删评失败");
        return;
      }
    }
    setPosts((prev) =>
      prev.map((p) =>
        p.id === postId
          ? {
              ...p,
              commentCount: Math.max(0, (p.commentCount ?? p.comments.length) - 1),
              comments: p.comments.filter((c) => c.id !== commentId),
            }
          : p,
      ),
    );
    setToast("评论已删除");
  }

  async function polishDraft() {
    if (polishingDraft) return;
    const rawInput = [draftTitle.trim(), draftBody.trim()].filter(Boolean).join("\n\n");
    if (!client) {
      if (!rawInput) {
        setToast("请先输入标题或正文草稿");
        return;
      }
      setToast("请先登录后使用奇点 AI 润色");
      return;
    }
    if (!rawInput) {
      setToast("请先输入标题或正文草稿，再点击 AI 润色");
      return;
    }
    setPolishingDraft(true);
    try {
      const targetChannelId =
        draftChannelId || articleChannels[0]?.id || textChannels[0]?.id || undefined;
      const res = await client.ai.polishPost({
        cmtyId: activeCosmosKey || undefined,
        channelId: targetChannelId,
        inputText: rawInput,
      });
      const polished = res.fullText?.trim();
      if (polished) {
        setDraftBody(polished);
        setToast("奇点 AI 已完成干货润色");
      } else {
        setToast("AI 未返回润色内容，请稍后重试");
      }
    } catch (err) {
      setToast(err instanceof Error ? `AI 润色失败：${err.message}` : "AI 润色失败");
    } finally {
      setPolishingDraft(false);
    }
  }

  async function generatePostDigest(post: ForumPost) {
    if (!client || digestingPostId === post.id) return;
    const inputText = [post.title, post.body || post.aiSummary].filter(Boolean).join("\n\n");
    if (!inputText.trim()) return;
    setDigestingPostId(post.id);
    try {
      const res = await client.ai.digestPost({
        cmtyId: activeCosmosKey || undefined,
        channelId: post.channelId || undefined,
        postId: post.id,
        inputText,
      });
      const summary = res.fullText?.trim();
      if (summary) {
        setPosts((prev) =>
          prev.map((p) => (p.id === post.id ? { ...p, aiSummary: summary } : p)),
        );
        setMyCollectionPosts((prev) =>
          prev.map((p) => (p.id === post.id ? { ...p, aiSummary: summary } : p)),
        );
        setStandalonePost((prev) =>
          prev && prev.id === post.id ? { ...prev, aiSummary: summary } : prev,
        );
        setToast("已生成 AI 30 秒省流摘要");
      }
    } catch (err) {
      setToast(err instanceof Error ? `AI 摘要失败：${err.message}` : "AI 摘要服务暂不可用");
    } finally {
      setDigestingPostId(null);
    }
  }

  async function publishPost() {
    const title = draftTitle.trim();
    const body = draftBody.trim();
    if (!title || !body) {
      setToast("请填写帖子标题与正文");
      return;
    }
    let articleId = `p_${Date.now()}`;
    let version = 1;
    const targetChId =
      draftChannelId ||
      (effectiveChannelId !== "all" ? effectiveChannelId : articleChannels[0]?.id) ||
      activeChannelId;
    const targetChName = channels.find((c) => c.id === targetChId)?.name;
    if (client && targetChId) {
      try {
        await client.cmch
          .setArticleChannel(targetChId, { requestId: createRequestId("en_art"), enabled: true })
          .catch(() => {});
        const created = await client.cmch.createArticle(targetChId, {
          requestId: createRequestId("art"),
          title,
          body,
          tags: draftTag.trim() ? [draftTag.trim()] : [],
          allowReply: true,
          previewable: draftPreviewable,
        });
        articleId = created.articleId;
        version = created.version;
      } catch (err) {
        setToast(err instanceof Error ? `发帖失败：${err.message}` : "发布帖子失败");
        return;
      }
    }
    const newPost: ForumPost = {
      id: articleId,
      channelId: targetChId || undefined,
      channelName: targetChName,
      version,
      contentVersion: 1,
      tag: draftTag.trim() || targetChName || "干货帖",
      tags: draftTag.trim() ? [draftTag.trim()] : [],
      author: profile.name,
      time: "刚刚",
      pinned: false,
      essence: false,
      locked: false,
      previewable: draftPreviewable,
      previewApproved: false,
      likes: 0,
      title,
      aiSummary: body.slice(0, 48).replace(/\s+/g, " ") + (body.length > 48 ? "…" : ""),
      body,
      comments: [],
    };
    setPosts((prev) => [newPost, ...prev]);
    setDraftTitle("");
    setDraftBody("");
    setPublishOpen(false);
    setActivePostId(newPost.id);
    setToast("干货帖已发布");
  }

  async function handleSaveArticleEdit() {
    if (!activePost) return;
    const nextTitle = editTitle.trim();
    const nextBody = editBody.trim();
    if (!nextTitle || !nextBody) {
      setToast("标题与正文不能为空");
      return;
    }
    const chId = activePost.channelId || activeChannelId;
    const nextTags = editTag.trim() ? [editTag.trim()] : [];
    setSavingEdit(true);
    try {
      if (client && chId) {
        const updated = await client.cmch.updateArticle(chId, {
          articleId: activePost.id,
          requestId: createRequestId("upd_art"),
          expectedVersion: activePost.version ?? 1,
          title: nextTitle,
          body: nextBody,
          tags: nextTags,
        });
        const patch = (item: ForumPost): ForumPost =>
          item.id === activePost.id
            ? {
                ...item,
                title: updated.title || nextTitle,
                body: updated.body || nextBody,
                tags: updated.tags ?? nextTags,
                tag: updated.tags?.[0] || nextTags[0] || item.tag,
                version: updated.version ?? item.version,
                contentVersion: updated.contentVersion ?? item.contentVersion,
              }
            : item;
        setPosts((prev) => prev.map(patch));
        setMyCollectionPosts((prev) => prev.map(patch));
      }
      setEditPostOpen(false);
      setToast("帖子已更新");
    } catch (err) {
      setToast(err instanceof Error ? `更新失败：${err.message}` : "更新帖子失败");
    } finally {
      setSavingEdit(false);
    }
  }

  async function toggleAuthorReplyAllowed(post: ForumPost) {
    const chId = post.channelId || activeChannelId;
    if (!client || !chId) return;
    const nextAllowed = Boolean(post.locked);
    try {
      const res = await client.cmch.setReplyAllowed(chId, {
        articleId: post.id,
        requestId: createRequestId("reply_allow"),
        expectedVersion: post.version ?? 1,
        allowed: nextAllowed,
      });
      const patch = (item: ForumPost): ForumPost =>
        item.id === post.id
          ? {
              ...item,
              locked: Boolean(res.authorClosed || res.moderatorClosed),
              version: res.version,
            }
          : item;
      setPosts((prev) => prev.map(patch));
      setMyCollectionPosts((prev) => prev.map(patch));
      setToast(nextAllowed ? "已开启帖子评论" : "已关闭帖子评论");
    } catch (err) {
      setToast(err instanceof Error ? `操作失败：${err.message}` : "切换评论权限失败");
    }
  }

  if (activePostId && !activePost) {
    return (
      <section className="mx-auto w-full max-w-[960px] px-5 py-7">
        <div className="mb-4">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setActivePostId(null);
              setStandalonePost(null);
            }}
          >
            <ChevronLeft className="h-4 w-4" />
            {t.forum.backToList}
          </Button>
        </div>
        <div className="flex items-center justify-center gap-2 rounded-[16px] border border-[var(--e-border)] bg-[var(--e-surface-solid)] py-16 text-xs text-[var(--e-muted)]">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>正在定位并加载原帖…</span>
        </div>
      </section>
    );
  }

  if (activePost) {
    const isAuthor = Boolean(user?.userId && activePost.authorId === user.userId);
    return (
      <section className="mx-auto w-full max-w-[960px] px-5 py-7">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setActivePostId(null);
              if (forumReturnTab === "channel") {
                setForumReturnTab(null);
                setSpaceTab("channel");
              }
            }}
          >
            <ChevronLeft className="h-4 w-4" />
            {forumReturnTab === "channel" ? t.forum.backToChannel : t.forum.backToList}
          </Button>
          <div className="flex flex-wrap items-center gap-1.5">
            {isAuthor && (
              <>
                <Button
                  variant="soft"
                  size="sm"
                  onClick={() => {
                    setEditTitle(activePost.title);
                    setEditBody(activePost.body);
                    setEditTag(activePost.tags?.[0] || "");
                    setEditPostOpen(true);
                  }}
                >
                  <Pencil className="h-3.5 w-3.5" />
                  编辑
                </Button>
                {!canManagePosts && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => void toggleAuthorReplyAllowed(activePost)}
                  >
                    <Lock className="h-3.5 w-3.5" />
                    {activePost.locked ? "开启评论" : "关闭评论"}
                  </Button>
                )}
              </>
            )}
            {canManagePosts && (
              <>
                <Button
                  variant={activePost.previewApproved ? "soft" : "primary"}
                  size="sm"
                  onClick={() => void togglePreviewApproval(activePost)}
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  {activePost.previewApproved ? t.forum.revokeApprove : t.forum.approve}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => toggleField(activePost.id, "pinned", "置顶")}
                >
                  <Pin className="h-3.5 w-3.5" />
                  {activePost.pinned ? t.forum.unpin : t.forum.pin}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => toggleField(activePost.id, "essence", "精华")}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {activePost.essence ? t.forum.unfeature : t.forum.feature}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => toggleField(activePost.id, "locked", "锁评")}
                >
                  <Lock className="h-3.5 w-3.5" />
                  {activePost.locked ? t.forum.unlock : t.forum.lock}
                </Button>
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => setDeleteConfirmPost(activePost)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {t.forum.delete}
                </Button>
              </>
            )}
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                const authorId = activePost.authorId?.trim();
                const canReportAuthor = Boolean(authorId && authorId !== user?.userId);
                onReportPost(
                  canReportAuthor
                    ? {
                        label: `干货帖：${activePost.title}`,
                        kind: "user",
                        targetId: authorId,
                        blockUserId: authorId,
                        blockUserName: activePost.author,
                      }
                    : {
                        label: `干货帖：${activePost.title}`,
                        kind: activeCosmosKey ? "community" : "app",
                        targetId: activeCosmosKey || undefined,
                      },
                );
              }}
            >
              <Flag className="h-3.5 w-3.5" />
              {t.forum.report}
            </Button>
          </div>
        </div>

        <article className="rounded-[16px] border border-[var(--e-border)] bg-[var(--e-surface-solid)] p-6 shadow-[var(--e-shadow)]">
          <div className="mb-2.5 flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
            {activePost.pinned && (
              <span className="rounded-[6px] bg-[var(--e-accent-soft)] px-2 py-0.5 text-[var(--e-accent)]">
                置顶
              </span>
            )}
            {activePost.essence && (
              <span className="rounded-[6px] bg-[var(--e-ai-soft)] px-2 py-0.5 text-[var(--e-ai)]">
                精华
              </span>
            )}
            {activePost.previewApproved ? (
              <span className="inline-flex items-center gap-1 rounded-[6px] bg-[var(--e-success-soft)] px-2 py-0.5 text-[var(--e-success)]">
                <CheckCircle2 className="h-3 w-3" />
                {t.forum.approvedBadge}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-[6px] bg-[var(--e-surface-soft)] px-2 py-0.5 text-[var(--e-text-3)]">
                <Lock className="h-3 w-3" />
                {t.forum.pendingBadge}
              </span>
            )}
            {activePost.locked && (
              <span className="rounded-[6px] bg-[var(--e-surface-soft)] px-2 py-0.5 text-[var(--e-text-3)]">
                已锁评
              </span>
            )}
            <span className="rounded-[6px] bg-[var(--e-surface-soft)] px-2 py-0.5 text-[var(--e-text-2)]">
              {activePost.tag}
            </span>
            <span className="text-[var(--e-text-3)] font-normal">
              {activePost.author} · {activePost.time}
            </span>
          </div>

          <h1 className="text-[20px] font-bold tracking-tight text-[var(--e-text)]">
            {activePost.title}
          </h1>

          {featureFlags.enableAi && (
            <div className="mt-4 flex items-start justify-between gap-3 rounded-[12px] border border-[var(--e-border)] bg-[var(--e-ai-soft)] px-3.5 py-2.5 text-[12.5px] leading-relaxed text-[var(--e-text-2)]">
              <div className="min-w-0 flex-1 whitespace-pre-wrap">
                <span className="mr-1.5 font-semibold text-[var(--e-ai)]">AI 30 秒摘要</span>
                {activePost.aiSummary || "点击右侧按钮，用奇点 AI 提炼本帖核心要点。"}
              </div>
              {client && (
                <button
                  type="button"
                  disabled={digestingPostId === activePost.id}
                  onClick={() => void generatePostDigest(activePost)}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md border border-[var(--e-ai-border)] bg-[var(--e-surface)] px-2 py-1 text-[11px] font-medium text-[var(--e-ai)] transition hover:bg-[var(--e-hover)] disabled:opacity-50"
                >
                  <Sparkles className="h-3 w-3" />
                  <span>{digestingPostId === activePost.id ? "提炼中…" : "AI 提炼"}</span>
                </button>
              )}
            </div>
          )}

          {detailLoading && !activePost.body ? (
            <div className="mt-5 space-y-2.5">
              <div className="h-4 w-full animate-pulse rounded bg-[var(--e-subtle)]" />
              <div className="h-4 w-5/6 animate-pulse rounded bg-[var(--e-subtle)]" />
              <div className="h-40 w-72 animate-pulse rounded-[12px] bg-[var(--e-subtle)]" />
            </div>
          ) : (
            <ArticleBodyRenderer body={activePost.body} />
          )}

          <div className="mt-6 flex flex-wrap items-center gap-2.5 border-t border-[var(--e-border-subtle)] pt-4">
            {(() => {
              const isLiked = Boolean(likedIds[activePost.id] ?? activePost.reactedByMe);
              const isBookmarked = Boolean(bookmarkedIds[activePost.id] ?? activePost.bookmarkedByMe);
              return (
                <>
                  <Button
                    variant={isLiked ? "soft" : "ghost"}
                    size="sm"
                    onClick={() => void toggleLike(activePost.id)}
                  >
                    <Heart
                      className={`h-3.5 w-3.5 ${isLiked ? "fill-current text-[var(--e-accent)]" : ""}`}
                    />
                    <span>{isLiked ? t.forum.liked : t.forum.like} {activePost.likes}</span>
                  </Button>
                  <Button
                    variant={isBookmarked ? "soft" : "ghost"}
                    size="sm"
                    onClick={() => void toggleBookmark(activePost.id)}
                  >
                    <Bookmark
                      className={`h-3.5 w-3.5 ${isBookmarked ? "fill-current text-[var(--e-accent)]" : ""}`}
                    />
                    <span>{isBookmarked ? t.forum.bookmarked : t.forum.bookmark}</span>
                  </Button>
                </>
              );
            })()}
            <span className="inline-flex items-center gap-1.5 text-[12.5px] text-[var(--e-text-3)]">
              <MessageSquare className="h-3.5 w-3.5" />
              {t.forum.commentsCount(Math.max(activePost.commentCount ?? 0, activePost.comments.length))}
            </span>
          </div>
        </article>

        <section className="mt-4 rounded-[16px] border border-[var(--e-border)] bg-[var(--e-surface-solid)] p-5 shadow-[var(--e-shadow)]">
          <h2 className="mb-3 text-[13.5px] font-semibold text-[var(--e-text)]">
            {t.forum.discussionTitle(Math.max(activePost.commentCount ?? 0, activePost.comments.length))}
          </h2>

          {detailLoading && activePost.comments.length === 0 ? (
            <div className="space-y-3 py-3">
              <div className="h-12 w-full animate-pulse rounded-[10px] bg-[var(--e-subtle)]" />
              <div className="h-12 w-4/5 animate-pulse rounded-[10px] bg-[var(--e-subtle)]" />
            </div>
          ) : activePost.comments.length === 0 ? (
            <p className="py-4 text-center text-[12.5px] text-[var(--e-text-3)]">
              还没有评论，来补充你的想法吧。
            </p>
          ) : (
            <div className="divide-y divide-[var(--e-border-subtle)]">
              {activePost.comments.map((comment) => (
                <div key={comment.id} className="flex items-start justify-between gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-[12px]">
                      <span className="font-semibold text-[var(--e-text)]">{comment.author}</span>
                      <span className="text-[var(--e-text-3)]">{comment.time}</span>
                    </div>
                    <p className="mt-1 whitespace-pre-wrap text-[13.5px] leading-relaxed text-[var(--e-text-2)]">
                      {comment.text}
                    </p>
                  </div>
                  {(canManagePosts || (user?.userId && comment.authorId === user.userId)) && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => void deleteComment(activePost.id, comment.id, comment.authorId)}
                    >
                      删除
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}

          {activePost.locked ? (
            <div className="mt-4 flex items-center gap-2 rounded-[10px] border border-[var(--e-border)] bg-[var(--e-surface-soft)] px-3.5 py-2.5 text-[12.5px] text-[var(--e-text-3)]">
              <Lock className="h-4 w-4 shrink-0" />
              管理员已锁定本帖评论，当前仅支持浏览与收藏。
            </div>
          ) : (
            <div className="mt-4 flex items-center gap-2">
              <input
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    submitReply();
                  }
                }}
                placeholder="写下你的补充或提问…"
                className="h-9 flex-1 rounded-[9px] border border-[var(--e-border)] bg-[var(--e-surface-soft)] px-3 text-[13px] text-[var(--e-text)] outline-none focus:border-[var(--e-accent)]"
              />
              <Button variant="primary" size="md" onClick={submitReply}>
                发表评论
              </Button>
            </div>
          )}
        </section>

        <Dialog
          open={editPostOpen}
          onClose={() => !savingEdit && setEditPostOpen(false)}
          title="编辑帖子"
          subtitle="修改后的内容将实时同步给社群成员"
          size="lg"
          footer={
            <>
              <Button variant="ghost" disabled={savingEdit} onClick={() => setEditPostOpen(false)}>
                取消
              </Button>
              <Button
                variant="primary"
                disabled={savingEdit || !editTitle.trim() || !editBody.trim()}
                onClick={() => void handleSaveArticleEdit()}
              >
                {savingEdit ? "保存中…" : "保存修改"}
              </Button>
            </>
          }
        >
          <div className="space-y-3">
            <label className="block">
              <span className="mb-1 block text-[12px] font-medium text-[var(--e-text-2)]">标题</span>
              <input
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                className="h-9.5 w-full rounded-[10px] border border-[var(--e-border)] bg-[var(--e-surface-soft)] px-3 text-[13px] text-[var(--e-text)]"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[12px] font-medium text-[var(--e-text-2)]">
                标签（选填）
              </span>
              <input
                value={editTag}
                onChange={(e) => setEditTag(e.target.value)}
                placeholder="例如：攻略 / 复盘"
                className="h-9 w-full rounded-[10px] border border-[var(--e-border)] bg-[var(--e-surface-soft)] px-3 text-[12.5px] text-[var(--e-text)]"
              />
            </label>
            <div className="block">
              <span className="mb-1.5 block text-[12px] font-medium text-[var(--e-text-2)]">
                正文内容
              </span>
              <RichArticleEditor
                value={editBody}
                onChange={setEditBody}
                rows={8}
              />
            </div>
          </div>
        </Dialog>

        <Dialog
          open={Boolean(deleteConfirmPost)}
          onClose={() => setDeleteConfirmPost(null)}
          title="删除干货帖"
          subtitle="删除后不可恢复，所有关联评论也将同步移除。"
          size="sm"
          footer={
            <>
              <Button variant="ghost" onClick={() => setDeleteConfirmPost(null)}>
                取消
              </Button>
              <Button variant="danger" onClick={confirmDeletePost}>
                确认删除
              </Button>
            </>
          }
        >
          <p className="text-[13px] leading-relaxed text-[var(--e-text-2)]">
            确认要永久删除帖子「{deleteConfirmPost?.title}」吗？
          </p>
        </Dialog>
      </section>
    );
  }

  return (
    <section className="mx-auto w-full max-w-[1120px] px-5 py-7">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-bold tracking-tight text-[var(--e-text)]">
            {t.forum.title}
          </h1>
          <p className="mt-0.5 text-[12.5px] text-[var(--e-text-3)]">
            {articleChannels.length > 0
              ? `${articleChannels.length} · ${t.brief.postsCount(posts.length)}`
              : t.brief.noPostsHint}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {canManagePosts && (
            <Button variant="ghost" size="md" onClick={onOpenManagePosts}>
              <Settings2 className="h-4 w-4" />
              {t.forum.managePosts}
            </Button>
          )}
          <Button
            variant="primary"
            size="md"
            onClick={() => {
              setDraftChannelId(
                effectiveChannelId !== "all"
                  ? effectiveChannelId
                  : articleChannels[0]?.id || textChannels[0]?.id || activeChannelId,
              );
              setPublishOpen(true);
            }}
          >
            <Plus className="h-4 w-4" />
            {t.forum.publishPost}
          </Button>
        </div>
      </div>

      {/* 已开通频道帖的频道快速切换条 */}
      {articleChannels.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setSelectedChannelId("all");
              setFilter("all");
            }}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-[12px] font-medium transition ${
              effectiveChannelId === "all"
                ? "border-[var(--e-accent)] bg-[var(--e-active)] text-[var(--e-accent)]"
                : "border-[var(--e-border)] bg-[var(--e-glass)] text-[var(--e-ink2)] hover:bg-[var(--e-surface)]"
            }`}
          >
            <span>{t.forum.allPostChannels}</span>
            <span className="tabular-nums opacity-75">{posts.length}</span>
          </button>
          {articleChannels.map((ch) => {
            const active = effectiveChannelId === ch.id;
            return (
              <button
                key={ch.id}
                type="button"
                onClick={() => {
                  setSelectedChannelId(ch.id);
                  setFilter("all");
                }}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-[12px] font-medium transition ${
                  active
                    ? "border-[var(--e-accent)] bg-[var(--e-active)] text-[var(--e-accent)]"
                    : "border-[var(--e-border)] bg-[var(--e-glass)] text-[var(--e-ink2)] hover:bg-[var(--e-surface)]"
                }`}
              >
                <FileText className="h-3 w-3" />
                <span>{ch.name}</span>
                <span className="tabular-nums opacity-75">{ch.articleCount ?? 0}</span>
              </button>
            );
          })}
        </div>
      )}

      <div className="mb-4 overflow-x-auto pb-1">
        <SegmentedControl
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: t.forum.filterAll },
            { value: "essence", label: t.forum.filterEssence },
            { value: "my_posts", label: "我的帖子" },
            { value: "my_bookmarks", label: "我的收藏" },
            ...(canManagePosts
              ? [
                  {
                    value: "pending_review",
                    label: t.forum.filterPending(pendingReviewCount),
                  },
                ]
              : []),
            ...dynamicTags.map((tagItem) => ({ value: tagItem, label: tagItem })),
          ]}
        />
      </div>

      <div className="overflow-hidden rounded-[20px] border border-[var(--e-border)] bg-[var(--e-glass)] backdrop-blur-xl shadow-[var(--e-shadow)]">
        {myCollectionLoading && (filter === "my_posts" || filter === "my_bookmarks") ? (
          <div className="px-6 py-14 text-center text-[13px] text-[var(--e-text-3)]">
            正在加载列表…
          </div>
        ) : visiblePosts.length === 0 ? (
          <div className="px-6 py-14 text-center text-[13px] text-[var(--e-text-3)]">
            当前分类下还没有干货帖，点击右上角「发布帖子」分享第一篇吧。
          </div>
        ) : (
          <div className="divide-y divide-[var(--e-border-subtle)]">
            {visiblePosts.map((post) => (
              <div
                key={post.id}
                onClick={() => void openPostDetail(post)}
                className="group cursor-pointer px-6 py-4.5 transition-colors hover:bg-[var(--e-surface)]"
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="mb-1.5 flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
                      {post.pinned && (
                        <span className="rounded-[6px] bg-[var(--e-accent-soft)] px-1.5 py-0.5 text-[var(--e-accent)]">
                          置顶
                        </span>
                      )}
                      {post.essence && (
                        <span className="rounded-[6px] bg-[var(--e-ai-soft)] px-1.5 py-0.5 text-[var(--e-ai)]">
                          精华
                        </span>
                      )}
                      {post.previewApproved ? (
                        <span className="inline-flex items-center gap-0.5 rounded-[6px] bg-[var(--e-success-soft)] px-1.5 py-0.5 text-[var(--e-success)]">
                          <CheckCircle2 className="h-2.5 w-2.5" />
                          {t.forum.approvedBadge}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-0.5 rounded-[6px] bg-[var(--e-surface-soft)] px-1.5 py-0.5 text-[var(--e-text-3)]">
                          <Lock className="h-2.5 w-2.5" />
                          {t.forum.pendingBadge}
                        </span>
                      )}
                      {post.locked && (
                        <span className="rounded-[6px] bg-[var(--e-surface-soft)] px-1.5 py-0.5 text-[var(--e-text-3)]">
                          锁评
                        </span>
                      )}
                      {post.channelName && (
                        <span className="inline-flex items-center gap-1 rounded-[6px] bg-[var(--e-active)] px-1.5 py-0.5 text-[var(--e-accent)]">
                          <FileText className="h-2.5 w-2.5" />
                          {post.channelName}
                        </span>
                      )}
                      {post.tag && post.tag !== post.channelName && (
                        <span className="rounded-[6px] bg-[var(--e-surface-soft)] px-1.5 py-0.5 text-[var(--e-text-2)]">
                          {post.tag}
                        </span>
                      )}
                      <span className="font-normal text-[var(--e-text-3)]">
                        {post.author} · {post.time}
                      </span>
                    </div>

                    <h2 className="text-[15.5px] font-semibold text-[var(--e-text)] transition-colors group-hover:text-[var(--e-accent)]">
                      {post.title}
                    </h2>

                    {featureFlags.enableAi && (
                      <p className="mt-1.5 truncate text-[12.5px] text-[var(--e-text-2)]">
                        <span className="mr-1.5 font-semibold text-[var(--e-ai)]">AI 摘要</span>
                        {post.aiSummary}
                      </p>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-3 pt-1 text-[12px] text-[var(--e-text-3)]">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void toggleLike(post.id);
                      }}
                      className={`inline-flex cursor-pointer items-center gap-1 rounded-full px-2 py-0.5 transition hover:bg-[var(--e-hover)] ${
                        (likedIds[post.id] ?? post.reactedByMe)
                          ? "font-medium text-[var(--e-accent)]"
                          : ""
                      }`}
                    >
                      <Heart
                        className={`h-3.5 w-3.5 ${
                          (likedIds[post.id] ?? post.reactedByMe) ? "fill-current" : ""
                        }`}
                      />
                      <span>{post.likes}</span>
                    </button>
                    <span className="inline-flex items-center gap-1">
                      <MessageSquare className="h-3.5 w-3.5" />
                      {Math.max(post.commentCount ?? 0, post.comments.length)}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <Dialog
        open={publishOpen}
        onClose={() => setPublishOpen(false)}
        title="发布干货帖"
        subtitle="分享你的拆解经验、工具实操或避坑清单"
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setPublishOpen(false)}>
              取消
            </Button>
            <Button variant="primary" onClick={publishPost}>
              发布到干货区
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1.5 block text-[12px] font-medium text-[var(--e-text-2)]">
                发布到帖子频道
              </span>
              <select
                value={draftChannelId}
                onChange={(e) => setDraftChannelId(e.target.value)}
                className="h-9 w-full rounded-[9px] border border-[var(--e-border)] bg-[var(--e-surface-soft)] px-2.5 text-[13px] text-[var(--e-text)] outline-none focus:border-[var(--e-accent)]"
              >
                {(articleChannels.length > 0 ? articleChannels : textChannels).map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    {ch.name}
                    {ch.articleEnabled ? "（已开通频道帖）" : ""}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1.5 block text-[12px] font-medium text-[var(--e-text-2)]">
                帖子标签
              </span>
              <div className="flex items-center gap-2">
                <input
                  value={draftTag}
                  onChange={(e) => setDraftTag(e.target.value)}
                  placeholder="例如：公会章程、攻略、复盘"
                  className="h-9 flex-1 rounded-[9px] border border-[var(--e-border)] bg-[var(--e-surface-soft)] px-3 text-[13px] text-[var(--e-text)] outline-none focus:border-[var(--e-accent)]"
                />
                {featureFlags.enableAi && (
                  <Button
                    variant="ai"
                    size="sm"
                    disabled={polishingDraft}
                    onClick={() => void polishDraft()}
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    {polishingDraft ? "润色中…" : "AI 润色"}
                  </Button>
                )}
              </div>
            </label>
          </div>

          <label className="block">
            <span className="mb-1.5 block text-[12px] font-medium text-[var(--e-text-2)]">
              帖子标题
            </span>
            <input
              value={draftTitle}
              onChange={(e) => setDraftTitle(e.target.value)}
              placeholder="例如：爆款短剧前 3 集钩子拆解模板"
              className="h-10 w-full rounded-[9px] border border-[var(--e-border)] bg-[var(--e-surface-soft)] px-3 text-[13.5px] text-[var(--e-text)] outline-none focus:border-[var(--e-accent)]"
            />
          </label>

          <div className="block">
            <span className="mb-1.5 block text-[12px] font-medium text-[var(--e-text-2)]">
              正文内容
            </span>
            <RichArticleEditor
              value={draftBody}
              onChange={setDraftBody}
              rows={7}
              placeholder="写下你的核心方法、关键步骤，支持直接粘贴截图或点工具栏排版…"
            />
          </div>

          <div className="flex items-center justify-between gap-3 rounded-[10px] border border-[var(--e-border)] bg-[var(--e-surface-soft)] px-3.5 py-2.5">
            <div>
              <div className="text-[12.5px] font-medium text-[var(--e-text)]">
                申请开放对外预览（非成员访客可见摘要）
              </div>
              <div className="text-[11px] text-[var(--e-text-3)]">
                发布后群内成员立即可见；管理员开放对外预览前仅群内可见
              </div>
            </div>
            <Switch
              label="申请开放对外预览"
              checked={draftPreviewable}
              onChange={setDraftPreviewable}
            />
          </div>
        </div>
      </Dialog>

      <Dialog
        open={Boolean(deleteConfirmPost)}
        onClose={() => setDeleteConfirmPost(null)}
        title="删除干货帖"
        subtitle="删除后不可恢复，所有关联评论也将同步移除。"
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleteConfirmPost(null)}>
              取消
            </Button>
            <Button variant="danger" onClick={confirmDeletePost}>
              确认删除
            </Button>
          </>
        }
      >
        <p className="text-[13px] leading-relaxed text-[var(--e-text-2)]">
          确认要永久删除帖子「{deleteConfirmPost?.title}」吗？
        </p>
      </Dialog>
    </section>
  );
}
