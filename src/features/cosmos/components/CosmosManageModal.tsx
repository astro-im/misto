"use client";
/** 宇宙管理二级/三级弹窗：宇宙设置、频道分组与频道改名/移动/授权、角色改名/删除/权限、帖子治理与成员审批。 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import {
  ArrowDown,
  ArrowUp,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  FileText,
  Hash,
  Image as ImageIcon,
  Link2,
  Lock,
  Maximize2,
  Mic,
  Minimize2,
  PauseCircle,
  Pencil,
  Plus,
  RefreshCw,
  Settings2,
  Shield,
  ShieldAlert,
  Trash2,
  Users,
  X,
} from "lucide-react";
import type { InviteCode } from "@astro/sdk/browser";
import { Button } from "@/shared/ui/Button";
import { Dialog } from "@/shared/ui/Dialog";
import { MistoAvatar } from "@/shared/ui/MistoAvatar";
import { SegmentedControl } from "@/shared/ui/SegmentedControl";
import { Switch } from "@/shared/ui/Switch";
import { hubOpenAtom } from "@/shared/state/appAtoms";
import { useI18n } from "@/shared/i18n";
import {
  hasPermission,
  type CosmosRole,
  type PermissionCode,
} from "@/features/cosmos/permissions";
import { useMistoSdk } from "@/adapters/sdk/MistoSdkProvider";
import { createRequestId } from "@/adapters/sdk/mistoBridge";
import {
  activeChannelIdAtom,
  activeCosmosKeyAtom,
  channelGroupsAtom,
  channelsAtom,
  coldStartModeAtom,
  cosmosListAtom,
  cosmosMembersAtom,
  forumPostsAtom,
  joinRequestsAtom,
  personaAtom,
  rolesAtom,
  toastAtom,
} from "@/features/cosmos/model/mistoStore";
import { ManageMembersPanel } from "./ManageMembersPanel";
import { ManagePostsPanel } from "./ManagePostsPanel";
import { ManageSafetyPanel } from "./ManageSafetyPanel";

export type ManageTab =
  | "general"
  | "channels"
  | "roles"
  | "posts"
  | "members"
  | "safety"
  | "invites";

interface CosmosManageModalProps {
  open: boolean;
  initialTab?: ManageTab;
  onClose: () => void;
}

const PERMISSION_LABELS: { code: PermissionCode; label: string; desc: string }[] = [
  { code: "manage_channels", label: "频道与分组管理", desc: "创建、重命名、删除频道及设置私有授权" },
  { code: "manage_posts", label: "干货区治理", desc: "置顶、加精、锁评与删帖" },
  { code: "manage_roles", label: "角色与权限分配", desc: "新增、重命名自定义角色并调整成员身份" },
  { code: "approve_join", label: "入群审批", desc: "审核私密社群的新成员加入申请" },
  { code: "post_in_readonly", label: "只读频道发言", desc: "在「仅管理员发言」频道发送公告消息" },
];

export function CosmosManageModal({ open, initialTab = "general", onClose }: CosmosManageModalProps) {
  const { client, user } = useMistoSdk();
  const { t } = useI18n();
  const [cosmosList, setCosmosList] = useAtom(cosmosListAtom);
  const [activeKey, setActiveKey] = useAtom(activeCosmosKeyAtom);
  const [persona, setPersona] = useAtom(personaAtom);
  const [roles, setRoles] = useAtom(rolesAtom);
  const [groups, setGroups] = useAtom(channelGroupsAtom);
  const [channels, setChannels] = useAtom(channelsAtom);
  const [activeChannelId, setActiveChannelId] = useAtom(activeChannelIdAtom);
  const posts = useAtomValue(forumPostsAtom);
  const members = useAtomValue(cosmosMembersAtom);
  const joinRequests = useAtomValue(joinRequestsAtom);
  const setColdStart = useSetAtom(coldStartModeAtom);
  const setHubOpen = useSetAtom(hubOpenAtom);
  const setToast = useSetAtom(toastAtom);

  const currentCosmos = cosmosList.find((c) => c.key === activeKey) ?? cosmosList[0];

  const isOwner =
    persona === "owner" ||
    Boolean(currentCosmos?.ownerId && user?.userId && currentCosmos.ownerId === user.userId);
  const canManageChannels =
    isOwner || persona === "admin" || hasPermission(persona, "manage_channels", roles);
  const canManagePosts =
    isOwner || persona === "admin" || hasPermission(persona, "manage_posts", roles);
  const canManageRoles =
    isOwner || persona === "admin" || hasPermission(persona, "manage_roles", roles);
  const canApproveJoin =
    isOwner || persona === "admin" || hasPermission(persona, "approve_join", roles);

  const availableTabs = useMemo(() => {
    const tabs: { value: ManageTab; label: string }[] = [];
    if (canManageChannels || isOwner) tabs.push({ value: "general", label: t("manage_tab_general") });
    if (canManageChannels) tabs.push({ value: "channels", label: t("manage_tab_channels") });
    if (canManageRoles) tabs.push({ value: "roles", label: t("manage_tab_roles") });
    if (canManagePosts) tabs.push({ value: "posts", label: t("manage_tab_posts") });
    if (canManageRoles || canApproveJoin || isOwner) {
      tabs.push({ value: "members", label: t("manage_tab_members") });
    }
    if (canApproveJoin || canManageRoles || isOwner) {
      tabs.push({ value: "safety", label: t("manage_tab_safety") });
    }
    if (canManageChannels || isOwner) tabs.push({ value: "invites", label: t("manage_tab_invites") });
    return tabs;
  }, [canApproveJoin, canManageChannels, canManagePosts, canManageRoles, isOwner, t]);

  const [tab, setTab] = useState<ManageTab>(initialTab);
  const [mobileView, setMobileView] = useState<"menu" | "detail">(
    initialTab === "general" ? "menu" : "detail",
  );
  const contentScrollRef = useRef<HTMLDivElement | null>(null);

  const pendingPostsCount = useMemo(
    () => posts.filter((p) => !p.previewApproved && p.previewable).length,
    [posts],
  );
  const pendingJoinsCount = joinRequests.length;

  useEffect(() => {
    if (!open) return;
    if (availableTabs.some((t) => t.value === initialTab)) {
      setTab(initialTab);
      setMobileView(initialTab === "general" ? "menu" : "detail");
    } else if (availableTabs[0]) {
      setTab(availableTabs[0].value);
      setMobileView("menu");
    }
  }, [open, initialTab, availableTabs]);

  useEffect(() => {
    if (contentScrollRef.current) {
      contentScrollRef.current.scrollTop = 0;
    }
  }, [tab]);

  // 宇宙基础设置 & 隐私策略
  const [cosmosNameDraft, setCosmosNameDraft] = useState(currentCosmos?.name ?? "");
  const [cosmosDescDraft, setCosmosDescDraft] = useState(currentCosmos?.desc ?? "");
  const [descExpanded, setDescExpanded] = useState(false);
  const [savingGeneral, setSavingGeneral] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState<"banner" | "avatar" | null>(null);
  const [bannerUrlEditOpen, setBannerUrlEditOpen] = useState(false);
  const [bannerUrlDraft, setBannerUrlDraft] = useState(currentCosmos?.bannerUrl ?? "");
  const bannerFileRef = useRef<HTMLInputElement | null>(null);
  const avatarFileRef = useRef<HTMLInputElement | null>(null);
  const [accessRuleDraft, setAccessRuleDraft] = useState<"open" | "apply" | "invite">(
    currentCosmos?.accessRule ?? "open",
  );
  const [allowAddFriend, setAllowAddFriend] = useState(true);
  const [allowPrivateChat, setAllowPrivateChat] = useState(true);
  const [dangerAction, setDangerAction] = useState<"transfer" | "dissolve" | null>(null);
  const [dangerSubmitting, setDangerSubmitting] = useState(false);
  const [transferTargetId, setTransferTargetId] = useState<string>("");
  const [channelPermTarget, setChannelPermTarget] = useState<{ id: string; name: string } | null>(null);
  const [channelPermMap, setChannelPermMap] = useState<Record<string, string[]>>({});
  const [channelPermLoading, setChannelPermLoading] = useState(false);
  const [channelPermRoleCode, setChannelPermRoleCode] = useState<string>("member");

  // 全社群邀请码管理
  const [communityInvites, setCommunityInvites] = useState<InviteCode[]>([]);
  const [invitesLoading, setInvitesLoading] = useState(false);

  useEffect(() => {
    if (currentCosmos) {
      setCosmosNameDraft(currentCosmos.name);
      setCosmosDescDraft(currentCosmos.desc);
      setAccessRuleDraft(currentCosmos.accessRule ?? "open");
      setBannerUrlDraft(currentCosmos.bannerUrl ?? "");
    }
  }, [currentCosmos]);

  // 切换到「邀请管理」时拉取全社群邀请码
  useEffect(() => {
    if (!open || !client || !currentCosmos?.key) return;
    let cancelled = false;
    if (tab === "invites") {
      setInvitesLoading(true);
      void client.cmty
        .listInvites(currentCosmos.key)
        .then((list) => {
          if (!cancelled) setCommunityInvites(list ?? []);
        })
        .catch(() => {
          if (!cancelled) setCommunityInvites([]);
        })
        .finally(() => {
          if (!cancelled) setInvitesLoading(false);
        });
    }
    return () => {
      cancelled = true;
    };
  }, [open, tab, client, currentCosmos?.key]);

  useEffect(() => {
    if (!open || !client || !currentCosmos) return;
    let cancelled = false;
    void client.cmty
      .getSettingsList(currentCosmos.key)
      .then((res) => {
        if (cancelled) return;
        const list = res.settings ?? [];
        const addFriend = list.find((s) => s.settingKey === "allow_add_friend");
        const privChat = list.find((s) => s.settingKey === "allow_private_chat");
        setAllowAddFriend(
          addFriend
            ? addFriend.settingValue.trim().toLowerCase() !== "false" &&
                addFriend.settingValue.trim() !== "0"
            : true,
        );
        setAllowPrivateChat(
          privChat
            ? privChat.settingValue.trim().toLowerCase() !== "false" &&
                privChat.settingValue.trim() !== "0"
            : true,
        );
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [open, client, currentCosmos]);

  useEffect(() => {
    const firstNonOwner = members.find((m) => m.roleCode !== "owner");
    if (firstNonOwner && !transferTargetId) {
      setTransferTargetId(firstNonOwner.id);
    }
  }, [members, transferTargetId]);

  // 频道与分组状态（含重命名）
  const [newGroupName, setNewGroupName] = useState("");
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [editingGroupName, setEditingGroupName] = useState("");

  const [newChName, setNewChName] = useState("");
  const [newChGroupId, setNewChGroupId] = useState(groups[0]?.id ?? "");
  const [newChType, setNewChType] = useState<"text" | "voice">("text");
  const [newChPrivate, setNewChPrivate] = useState(false);
  const [newChSpeakMode, setNewChSpeakMode] = useState<"all" | "admin_only">("all");
  const [editingChannelId, setEditingChannelId] = useState<string | null>(null);
  const [editingChannelName, setEditingChannelName] = useState("");
  const [grantModeByCh, setGrantModeByCh] = useState<Record<string, "role" | "user">>({});
  const [grantTargetByCh, setGrantTargetByCh] = useState<Record<string, string>>({});

  useEffect(() => {
    if (groups.length > 0 && !groups.some((g) => g.id === newChGroupId)) {
      setNewChGroupId(groups[0].id);
    }
  }, [groups, newChGroupId]);

  // 角色状态（含重命名与删除）
  const [newRoleName, setNewRoleName] = useState("");
  const [selectedRoleCode, setSelectedRoleCode] = useState<string>("admin");
  const [editingRoleName, setEditingRoleName] = useState("");
  const [isRenamingRole, setIsRenamingRole] = useState(false);

  const selectedRole = roles.find((r) => r.code === selectedRoleCode) ?? roles[0];

  if (!open || availableTabs.length === 0 || !currentCosmos) return null;

  const isGeneralDirty =
    cosmosNameDraft.trim() !== currentCosmos.name ||
    cosmosDescDraft.trim() !== currentCosmos.desc;

  async function saveGeneral(): Promise<boolean> {
    const trimmed = cosmosNameDraft.trim();
    const desc = cosmosDescDraft.trim();
    if (!trimmed) {
      setToast("社群名称不能为空");
      return false;
    }
    setSavingGeneral(true);
    try {
      if (client) {
        await client.cmty.update(currentCosmos.key, {
          name: trimmed,
          description: desc,
        });
      }
      setCosmosList((prev) =>
        prev.map((c) =>
          c.key === currentCosmos.key
            ? {
                ...c,
                name: trimmed,
                desc: desc || c.desc,
              }
            : c,
        ),
      );
      setToast("名称与简介已保存");
      return true;
    } catch (err) {
      setToast(err instanceof Error ? `保存失败：${err.message}` : "保存社群设置失败");
      return false;
    } finally {
      setSavingGeneral(false);
    }
  }

  async function confirmDanger() {
    if (dangerSubmitting) return;
    if (dangerAction === "transfer") {
      const target = members.find((m) => m.id === transferTargetId);
      if (!target) {
        setToast("请选择接任成员");
        return;
      }
      setDangerSubmitting(true);
      try {
        if (client) {
          await client.cmty.transfer(currentCosmos.key, target.id);
        }
        setCosmosList((prev) =>
          prev.map((c) => (c.key === currentCosmos.key ? { ...c, ownerId: target.id } : c)),
        );
        setPersona("admin");
        setToast(`已向 ${target.name} 完成社群主转让`);
        setDangerAction(null);
      } catch (err) {
        setToast(err instanceof Error ? `转让失败：${err.message}` : "转让社群主失败");
      } finally {
        setDangerSubmitting(false);
      }
      return;
    }
    if (dangerAction === "dissolve") {
      setDangerSubmitting(true);
      try {
        if (client) {
          await client.cmty.dissolve(currentCosmos.key);
        }
        const remaining = cosmosList.filter((c) => c.key !== currentCosmos.key);
        setCosmosList(remaining);
        const nextJoined = remaining.find((c) => c.joined);
        if (nextJoined) {
          setActiveKey(nextJoined.key);
          setColdStart(false);
          setHubOpen(true);
        } else {
          setActiveKey("");
          setActiveChannelId("");
          setHubOpen(false);
          setColdStart(true);
        }
        setDangerAction(null);
        onClose();
        setToast(`社群「${currentCosmos.name}」已解散`);
      } catch (err) {
        setToast(err instanceof Error ? `解散失败：${err.message}` : "解散社群失败");
      } finally {
        setDangerSubmitting(false);
      }
    }
  }

  async function addGroup() {
    const name = newGroupName.trim();
    if (!name) return;
    let id = `g_${Date.now()}`;
    if (client) {
      try {
        const created = await client.cmch.createGroup(currentCosmos.key, name);
        id = created.groupId;
      } catch (err) {
        setToast(err instanceof Error ? `新建分组失败：${err.message}` : "新建分组失败");
        return;
      }
    }
    setGroups((prev) => [...prev.filter((g) => g.id !== "default"), { id, name }]);
    setNewChGroupId(id);
    setNewGroupName("");
    setToast(`已新建分组「${name}」`);
  }

  async function saveGroupRename(groupId: string) {
    const name = editingGroupName.trim();
    if (!name) {
      setToast("分组名称不能为空");
      return;
    }
    if (client && groupId !== "default") {
      try {
        await client.cmch.updateGroup(currentCosmos.key, groupId, name);
      } catch {
        try {
          await client.cmty.updateCategory(currentCosmos.key, groupId, name);
        } catch (err) {
          setToast(err instanceof Error ? `重命名分组失败：${err.message}` : "重命名分组失败");
          return;
        }
      }
    }
    setGroups((prev) => prev.map((g) => (g.id === groupId ? { ...g, name } : g)));
    setEditingGroupId(null);
    setEditingGroupName("");
    setToast(`分组已改名为「${name}」`);
  }

  async function deleteGroup(groupId: string) {
    const count = channels.filter((c) => c.groupId === groupId).length;
    if (count > 0) {
      setToast(`该分组下仍有 ${count} 个频道，请先移走或删除频道后再删分组`);
      return;
    }
    if (client && groupId !== "default") {
      try {
        await client.cmch.deleteGroup(currentCosmos.key, groupId);
      } catch {
        try {
          await client.cmty.deleteCategory(currentCosmos.key, groupId);
        } catch (err) {
          setToast(err instanceof Error ? `删除分组失败：${err.message}` : "删除分组失败");
          return;
        }
      }
    }
    setGroups((prev) => prev.filter((g) => g.id !== groupId));
    setToast("空分组已删除");
  }

  async function addChannel() {
    const name = newChName.trim();
    if (!name) return;
    let groupId = newChGroupId || groups[0]?.id || "";
    let id = `ch_${Date.now()}`;
    if (client) {
      try {
        if (!groupId || groupId === "default") {
          const createdGroup = await client.cmch.createGroup(currentCosmos.key, "交流频道");
          groupId = createdGroup.groupId;
          setGroups((prev) => [
            ...prev.filter((g) => g.id !== "default"),
            { id: groupId, name: createdGroup.groupName },
          ]);
          setNewChGroupId(groupId);
        }
        const created = await client.cmch.createChannel({
          communityId: currentCosmos.key,
          groupId,
          channelName: name,
          // 文字=0、语音=1，必须与 proto 的 CmtyChannelType 一致；
          // 语音频道后续才能进房与调 cmch.speak，文字频道服务端会拒绝。
          channelType: newChType === "voice" ? 1 : 0,
          isPrivate: newChPrivate,
        });
        id = created.channelId;
        if (newChSpeakMode === "admin_only") {
          await client.cmch.updateChannel(id, { muteAll: true }).catch(() => {});
        }
      } catch (err) {
        setToast(err instanceof Error ? `创建频道失败：${err.message}` : "创建频道失败");
        return;
      }
    }
    setChannels((prev) => [
      ...prev,
      {
        id,
        groupId,
        name,
        channelType: newChType,
        isPrivate: newChPrivate,
        speakMode: newChSpeakMode,
        access: newChPrivate ? [{ type: "role", id: "admin" }] : [],
      },
    ]);
    setNewChName("");
    setActiveChannelId(id);
    setToast(
      newChType === "voice" ? `已创建语音频道「${name}」` : `已创建文字频道 #${name}`,
    );
  }

  async function saveChannelRename(channelId: string) {
    const name = editingChannelName.trim();
    if (!name) {
      setToast("频道名称不能为空");
      return;
    }
    if (client) {
      try {
        await client.cmch.updateChannel(channelId, { channelName: name });
      } catch (err) {
        setToast(err instanceof Error ? `重命名频道失败：${err.message}` : "重命名频道失败");
        return;
      }
    }
    setChannels((prev) => prev.map((c) => (c.id === channelId ? { ...c, name } : c)));
    setEditingChannelId(null);
    setEditingChannelName("");
    setToast(`频道已改名为 #${name}`);
  }

  async function moveChannelGroup(channelId: string, nextGroupId: string) {
    if (!nextGroupId || nextGroupId === "default") return;
    if (client) {
      try {
        await client.cmch.moveToGroup(currentCosmos.key, channelId, nextGroupId);
      } catch (err) {
        setToast(err instanceof Error ? `移动分组失败：${err.message}` : "移动频道分组失败");
        return;
      }
    }
    setChannels((prev) =>
      prev.map((c) => (c.id === channelId ? { ...c, groupId: nextGroupId } : c)),
    );
    setToast("已调整频道所属分组");
  }

  async function addChannelGrant(channelId: string) {
    const mode = grantModeByCh[channelId] ?? "role";
    const defaultRole = roles.find((r) => r.code !== "owner")?.code ?? "admin";
    const defaultTarget = mode === "role" ? defaultRole : members[0]?.id ?? "";
    const targetId = grantTargetByCh[channelId] ?? defaultTarget;
    if (!targetId) return;

    const serverSubjectId =
      mode === "role"
        ? roles.find((r) => r.code === targetId)?.serverCode || targetId
        : targetId;

    if (client) {
      try {
        await client.cmch.grantAccess(channelId, [
          { subjectType: (mode === "role" ? 1 : 0) as never, subjectId: serverSubjectId },
        ]);
      } catch (err) {
        setToast(err instanceof Error ? `授权失败：${err.message}` : "添加授权失败");
        return;
      }
    }
    setChannels((prev) =>
      prev.map((ch) => {
        if (ch.id !== channelId) return ch;
        if (ch.access.some((a) => a.type === mode && a.id === targetId)) return ch;
        return { ...ch, access: [...ch.access, { type: mode, id: targetId }] };
      }),
    );
    setToast("已添加私有频道访问授权");
  }

  async function removeChannelGrant(channelId: string, type: "role" | "user", id: string) {
    const serverSubjectId =
      type === "role" ? roles.find((r) => r.code === id)?.serverCode || id : id;
    if (client) {
      try {
        await client.cmch.revokeAccess(channelId, [
          { subjectType: (type === "role" ? 1 : 0) as never, subjectId: serverSubjectId },
        ]);
      } catch (err) {
        setToast(err instanceof Error ? `撤销授权失败：${err.message}` : "撤销授权失败");
        return;
      }
    }
    setChannels((prev) =>
      prev.map((ch) =>
        ch.id === channelId
          ? { ...ch, access: ch.access.filter((a) => !(a.type === type && a.id === id)) }
          : ch,
      ),
    );
    setToast("已撤销访问授权");
  }

  async function addRole() {
    const name = newRoleName.trim();
    if (!name) return;
    let code = `role_${Date.now()}`;
    let serverCode = code;
    if (client) {
      try {
        const created = await client.cmty.createRole(currentCosmos.key, {
          roleName: name,
          priority: 40,
        });
        code = created.roleCode || code;
        serverCode = created.roleCode || code;
      } catch (err) {
        setToast(err instanceof Error ? `新建角色失败：${err.message}` : "新建角色失败");
        return;
      }
    }
    const nextRole: CosmosRole = {
      code,
      serverCode,
      name,
      priority: 40,
      locked: false,
      isSystem: false,
      permissions: [],
    };
    setRoles((prev) => [...prev, nextRole]);
    setSelectedRoleCode(code);
    setNewRoleName("");
    setToast(`已新建角色「${name}」`);
  }

  async function saveRoleRename(role: CosmosRole) {
    const name = editingRoleName.trim();
    if (!name) {
      setToast("角色名称不能为空");
      return;
    }
    if (client) {
      try {
        await client.cmty.updateRole(currentCosmos.key, {
          roleCode: role.serverCode || role.code,
          roleName: name,
        });
      } catch (err) {
        setToast(err instanceof Error ? `重命名角色失败：${err.message}` : "重命名角色失败");
        return;
      }
    }
    setRoles((prev) => prev.map((r) => (r.code === role.code ? { ...r, name } : r)));
    setIsRenamingRole(false);
    setEditingRoleName("");
    setToast(`角色已改名为「${name}」`);
  }

  async function deleteCustomRole(role: CosmosRole) {
    if (role.locked || role.isSystem) return;
    if (client) {
      try {
        await client.cmty.deleteRole(currentCosmos.key, role.serverCode || role.code);
      } catch (err) {
        setToast(err instanceof Error ? `删除角色失败：${err.message}` : "删除角色失败");
        return;
      }
    }
    setRoles((prev) => prev.filter((r) => r.code !== role.code));
    setSelectedRoleCode("admin");
    setToast(`已删除角色「${role.name}」`);
  }

  async function moveGroup(index: number, delta: -1 | 1) {
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= groups.length) return;
    const next = [...groups];
    const [moved] = next.splice(index, 1);
    next.splice(targetIdx, 0, moved);
    setGroups(next);
    if (client) {
      try {
        await client.cmty.reorderCategories(
          currentCosmos.key,
          next.map((g) => g.id),
        );
        setToast("分组顺序已更新");
      } catch (err) {
        setGroups(groups);
        setToast(err instanceof Error ? `排序失败：${err.message}` : "分组排序失败");
      }
    }
  }

  async function moveRole(index: number, delta: -1 | 1) {
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= roles.length) return;
    if (roles[index]?.locked || roles[targetIdx]?.locked) return;
    const next = [...roles];
    const [moved] = next.splice(index, 1);
    next.splice(targetIdx, 0, moved);
    setRoles(next);
    if (client) {
      try {
        await client.cmty.reorderRoles(
          currentCosmos.key,
          next.map((r) => r.serverCode || r.code),
        );
        setToast("角色优先级已更新");
      } catch (err) {
        setRoles(roles);
        setToast(err instanceof Error ? `排序失败：${err.message}` : "角色排序失败");
      }
    }
  }

  async function openChannelPermissions(ch: { id: string; name: string }) {
    setChannelPermTarget(ch);
    const firstRole = roles.find((r) => !r.locked)?.code ?? "member";
    setChannelPermRoleCode(firstRole);
    setChannelPermMap({});
    if (!client) return;
    setChannelPermLoading(true);
    try {
      const overlay = await client.cmch.getPermissions(ch.id);
      const nextMap: Record<string, string[]> = {};
      for (const rc of overlay.roleConfigs ?? []) {
        nextMap[rc.roleCode] = (rc.permissions ?? [])
          .filter((p) => p.defaultEnabled !== false)
          .map((p) => p.permissionKey);
      }
      setChannelPermMap(nextMap);
    } catch {
      /* 未设置覆盖时默认为空 */
    } finally {
      setChannelPermLoading(false);
    }
  }

  async function toggleChannelRolePermission(role: CosmosRole, permKey: PermissionCode) {
    if (!channelPermTarget || !client) return;
    const serverCode = role.serverCode || role.code;
    const currentKeys = channelPermMap[serverCode] ?? [];
    const exists = currentKeys.includes(permKey);
    const nextKeys = exists
      ? currentKeys.filter((k) => k !== permKey)
      : [...currentKeys, permKey];
    const nextMap = { ...channelPermMap, [serverCode]: nextKeys };
    setChannelPermMap(nextMap);
    try {
      await client.cmch.configurePermissions(
        channelPermTarget.id,
        Object.entries(nextMap).map(([roleCode, keys]) => ({
          roleCode,
          permissions: keys.map((permissionKey) => ({
            permissionKey,
            defaultEnabled: true,
          })),
        })),
      );
      setToast("单频道权限覆盖已保存");
    } catch (err) {
      setChannelPermMap(channelPermMap);
      setToast(err instanceof Error ? `保存失败：${err.message}` : "保存频道权限失败");
    }
  }

  async function toggleRolePermission(role: CosmosRole, perm: PermissionCode) {
    if (role.locked) return;
    const exists = role.permissions.includes(perm);
    const nextPermissions = exists
      ? role.permissions.filter((p) => p !== perm)
      : [...role.permissions, perm];

    if (client) {
      try {
        await client.cmty.configurePermissions(currentCosmos.key, [
          {
            roleCode: role.serverCode || role.code,
            permissions: nextPermissions.map((key) => ({
              permissionKey: key,
              defaultEnabled: true,
            })),
          },
        ]);
      } catch (err) {
        setToast(err instanceof Error ? `权限保存失败：${err.message}` : "权限保存失败");
        return;
      }
    }
    setRoles((prev) =>
      prev.map((r) => (r.code === role.code ? { ...r, permissions: nextPermissions } : r)),
    );
  }

  return (
    <>
      <Dialog
        open={open}
        onClose={onClose}
        title={t("manage_title", { name: currentCosmos.name })}
        subtitle={t("manage_subtitle")}
        size="xl"
        bodyClassName="p-0 overflow-hidden gap-0"
        footer={
          <Button
            variant="primary"
            disabled={savingGeneral}
            onClick={async () => {
              if (tab === "general" && isGeneralDirty) {
                const ok = await saveGeneral();
                if (!ok) return;
              }
              onClose();
            }}
          >
            {savingGeneral ? t("common_saving") : t("common_done")}
          </Button>
        }
      >
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          {/* 移动端一级分组菜单（类似 iOS 设置 / Discord 移动端，彻底告别丑陋的横向滑动 Tab） */}
          {mobileView === "menu" && (
            <div className="flex-1 overflow-y-auto bg-[var(--e-bg)] p-3.5 md:hidden">
              {(
                [
                  {
                    groupTitle: "基础配置",
                    keys: ["general", "channels", "roles"] as ManageTab[],
                  },
                  {
                    groupTitle: "内容与成员",
                    keys: ["posts", "members"] as ManageTab[],
                  },
                  {
                    groupTitle: "风控与增长",
                    keys: ["safety", "invites"] as ManageTab[],
                  },
                ] as const
              ).map((group) => {
                const groupItems = availableTabs.filter((item) => group.keys.includes(item.value));
                if (groupItems.length === 0) return null;
                return (
                  <div key={group.groupTitle} className="mb-4 last:mb-0">
                    <div className="mb-1.5 px-2 text-[11.5px] font-semibold tracking-wide text-[var(--e-muted)]">
                      {group.groupTitle}
                    </div>
                    <div className="divide-y divide-[var(--e-border-subtle)] overflow-hidden rounded-[14px] border border-[var(--e-border)] bg-[var(--e-surface)]">
                      {groupItems.map((item) => {
                        const meta =
                          item.value === "general"
                            ? { icon: Settings2, desc: "封面、头像、简介、隐私策略与高危操作" }
                            : item.value === "channels"
                              ? { icon: Hash, desc: "分组排序、文字/语音频道与私有授权" }
                              : item.value === "roles"
                                ? { icon: Shield, desc: "自定义角色名称与权限矩阵" }
                                : item.value === "posts"
                                  ? { icon: FileText, desc: "干货帖审核、置顶、精华与锁评" }
                                  : item.value === "members"
                                    ? { icon: Users, desc: "万人级搜索分页、角色分配与处罚" }
                                    : item.value === "safety"
                                      ? { icon: ShieldAlert, desc: "按 ID 快捷处置、入群审批与封禁/禁言名单" }
                                      : { icon: Link2, desc: "全社群邀请码状态监控与紧急停用" };
                        const Icon = meta.icon;
                        const badgeCount =
                          item.value === "posts"
                            ? pendingPostsCount
                            : item.value === "safety"
                              ? pendingJoinsCount
                              : 0;
                        return (
                          <button
                            key={item.value}
                            type="button"
                            onClick={() => {
                              setTab(item.value);
                              setMobileView("detail");
                            }}
                            className="flex w-full cursor-pointer items-center justify-between gap-3 px-3.5 py-3 text-left transition active:bg-[var(--e-hover)]"
                          >
                            <div className="flex min-w-0 items-center gap-3">
                              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-[var(--e-accent-soft)] text-[var(--e-accent)]">
                                <Icon className="h-4 w-4" />
                              </span>
                              <div className="min-w-0">
                                <div className="text-[13.5px] font-semibold text-[var(--e-ink)]">
                                  {item.label}
                                </div>
                                <div className="mt-0.5 truncate text-[11.5px] text-[var(--e-muted)]">
                                  {meta.desc}
                                </div>
                              </div>
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5">
                              {badgeCount > 0 && (
                                <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--e-accent)] px-1.5 text-[10.5px] font-semibold text-white">
                                  {badgeCount > 99 ? "99+" : badgeCount}
                                </span>
                              )}
                              <ChevronRight className="h-4 w-4 text-[var(--e-muted)]" />
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
              {isOwner && (
                <div className="mt-4">
                  <div className="mb-1.5 px-2 text-[11.5px] font-semibold tracking-wide text-[var(--e-danger)]">
                    高危操作
                  </div>
                  <div className="overflow-hidden rounded-[14px] border border-[var(--e-border)] bg-[var(--e-surface)]">
                    <button
                      type="button"
                      onClick={() => setDangerAction("dissolve")}
                      className="flex w-full cursor-pointer items-center justify-between gap-3 px-3.5 py-3 text-left transition active:bg-[var(--e-danger-soft)]"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-[var(--e-danger-soft)] text-[var(--e-danger)]">
                          <Trash2 className="h-4 w-4" />
                        </span>
                        <div className="min-w-0">
                          <div className="text-[13.5px] font-semibold text-[var(--e-danger)]">
                            解散当前社群
                          </div>
                          <div className="mt-0.5 truncate text-[11.5px] text-[var(--e-muted)]">
                            永久解散并从社群列表移除（需二次确认）
                          </div>
                        </div>
                      </div>
                      <ChevronRight className="h-4 w-4 shrink-0 text-[var(--e-danger)]" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 移动端二级详情页返回条 */}
          {mobileView === "detail" && (
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--e-border-subtle)] bg-[var(--e-surface-soft)]/80 px-3 py-2 md:hidden">
              <button
                type="button"
                onClick={() => setMobileView("menu")}
                className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-[12.5px] font-medium text-[var(--e-accent)] active:bg-[var(--e-hover)]"
              >
                <ChevronLeft className="h-4 w-4" />
                <span>全部设置</span>
              </button>
              <span className="truncate text-[13px] font-semibold text-[var(--e-ink)]">
                {availableTabs.find((x) => x.value === tab)?.label ?? ""}
              </span>
              <span className="w-16 shrink-0" />
            </div>
          )}

          {/* 宽屏左侧固定导航栏（切 Tab 弹窗宽高完全不变、零跳动） */}
          <aside className="hidden w-[196px] shrink-0 flex-col gap-1 border-r border-[var(--e-border-subtle)] bg-[var(--e-surface-soft)]/60 p-3 md:flex">
            {availableTabs.map((item) => {
              const active = tab === item.value;
              const Icon =
                item.value === "general"
                  ? Settings2
                  : item.value === "channels"
                    ? Hash
                    : item.value === "roles"
                      ? Shield
                      : item.value === "posts"
                        ? FileText
                        : item.value === "members"
                          ? Users
                          : item.value === "safety"
                            ? ShieldAlert
                            : Link2;
              const badgeCount =
                item.value === "posts"
                  ? pendingPostsCount
                  : item.value === "safety"
                    ? pendingJoinsCount
                    : 0;
              return (
                <button
                  key={item.value}
                  type="button"
                  onClick={() => setTab(item.value)}
                  className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-[10px] px-3 py-2 text-left text-[13px] transition-colors ${
                    active
                      ? "bg-[var(--e-accent-soft)] font-semibold text-[var(--e-accent)]"
                      : "font-medium text-[var(--e-text-2)] hover:bg-[var(--e-hover)] hover:text-[var(--e-text)]"
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {badgeCount > 0 && (
                    <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-[var(--e-accent)] px-1.5 text-[10.5px] font-semibold text-white">
                      {badgeCount > 99 ? "99+" : badgeCount}
                    </span>
                  )}
                </button>
              );
            })}
            {isOwner && (
              <div className="mt-auto border-t border-[var(--e-border-subtle)] pt-2">
                <button
                  type="button"
                  onClick={() => setDangerAction("dissolve")}
                  className="flex w-full cursor-pointer items-center gap-2.5 rounded-[10px] px-3 py-2 text-left text-[13px] font-medium text-[var(--e-danger)] transition-colors hover:bg-[var(--e-danger-soft)]"
                >
                  <Trash2 className="h-4 w-4 shrink-0" />
                  <span className="truncate">解散社群</span>
                </button>
              </div>
            )}
          </aside>

          {/* 右侧独立滚动内容区（移动端在 menu 态隐藏，仅在 detail 态展示） */}
          <div
            ref={contentScrollRef}
            className={`min-w-0 flex-1 overflow-y-auto px-3.5 py-4 sm:px-6 sm:py-5 ${
              mobileView === "menu" ? "hidden md:block" : "block"
            }`}
          >
            {/* 宇宙基础设置 */}
          {tab === "general" && (
            <div className="space-y-4">
              {/* 社群封面背景 & 头像上传/设置（接入 cmty.update banner & avatar） */}
              <div className="overflow-hidden rounded-[14px] border border-[var(--e-border)] bg-[var(--e-surface-soft)]">
                <div
                  className="relative h-28 w-full"
                  style={{ background: currentCosmos.gradient }}
                >
                  {currentCosmos.bannerUrl && (
                    <img
                      src={currentCosmos.bannerUrl}
                      alt={currentCosmos.name}
                      className="h-full w-full object-cover"
                    />
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/40 via-transparent to-transparent" />
                  <div className="absolute right-3 bottom-2.5 flex items-center gap-1.5">
                    <input
                      ref={bannerFileRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = "";
                        if (!file || !client) return;
                        setUploadingMedia("banner");
                        try {
                          const up = await client.attachment.uploadCommunityCover(file, {
                            fileName: file.name,
                            mimeType: file.type,
                          });
                          const url =
                            up.url ||
                            up.previewUrl ||
                            (await client.attachment.getPreviewUrl(up.attachmentId));
                          if (!url) {
                            throw new Error("未获取到有效的社群封面地址");
                          }
                          await client.cmty.update(currentCosmos.key, { banner: url });
                          setCosmosList((prev) =>
                            prev.map((c) =>
                              c.key === currentCosmos.key ? { ...c, bannerUrl: url } : c,
                            ),
                          );
                          setBannerUrlDraft(url);
                          setToast("社群封面背景已更新");
                        } catch (err) {
                          setToast(
                            err instanceof Error ? `封面上传失败：${err.message}` : "封面上传失败",
                          );
                        } finally {
                          setUploadingMedia(null);
                        }
                      }}
                    />
                    <button
                      type="button"
                      disabled={uploadingMedia === "banner"}
                      onClick={() => bannerFileRef.current?.click()}
                      className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full bg-black/55 px-2.5 text-[11px] font-medium text-white backdrop-blur-md transition hover:bg-black/75 disabled:opacity-50"
                    >
                      <ImageIcon className="h-3 w-3" />
                      <span>{uploadingMedia === "banner" ? "上传中…" : "更换封面"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setBannerUrlEditOpen((v) => !v)}
                      className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full bg-black/45 px-2.5 text-[11px] font-medium text-white backdrop-blur-md transition hover:bg-black/65"
                    >
                      <Link2 className="h-3 w-3" />
                      <span>填链接</span>
                    </button>
                    {currentCosmos.bannerUrl && (
                      <button
                        type="button"
                        onClick={async () => {
                          if (client) {
                            try {
                              await client.cmty.update(currentCosmos.key, { banner: "" });
                            } catch (err) {
                              setToast(
                                err instanceof Error ? `清除失败：${err.message}` : "清除封面失败",
                              );
                              return;
                            }
                          }
                          setCosmosList((prev) =>
                            prev.map((c) =>
                              c.key === currentCosmos.key ? { ...c, bannerUrl: undefined } : c,
                            ),
                          );
                          setBannerUrlDraft("");
                          setToast("已恢复默认晨雾背景");
                        }}
                        className="inline-flex h-7 cursor-pointer items-center rounded-full bg-black/45 px-2 text-[11px] text-white/90 backdrop-blur-md transition hover:bg-red-600/80"
                      >
                        清除
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
                  <div className="flex items-center gap-3">
                    <div className="relative -mt-7">
                      <MistoAvatar
                        src={currentCosmos.avatarUrl}
                        fallback={currentCosmos.avatar}
                        bg={currentCosmos.themeColor || currentCosmos.gradient}
                        alt={currentCosmos.name}
                        className="h-12 w-12 rounded-[14px] text-base ring-3 ring-[var(--e-surface-solid)] shadow-sm"
                      />
                      <input
                        ref={avatarFileRef}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          e.target.value = "";
                          if (!file || !client) return;
                          setUploadingMedia("avatar");
                          try {
                            const up = await client.attachment.uploadCommunityAvatar(file, {
                              fileName: file.name,
                              mimeType: file.type,
                            });
                            const url =
                              up.url ||
                              up.previewUrl ||
                              (await client.attachment.getPreviewUrl(up.attachmentId));
                            if (!url) {
                              throw new Error("未获取到有效的社群头像地址");
                            }
                            await client.cmty.update(currentCosmos.key, { avatar: url });
                            setCosmosList((prev) =>
                              prev.map((c) =>
                                c.key === currentCosmos.key ? { ...c, avatarUrl: url } : c,
                              ),
                            );
                            setToast("社群头像已更新");
                          } catch (err) {
                            setToast(
                              err instanceof Error ? `头像上传失败：${err.message}` : "头像上传失败",
                            );
                          } finally {
                            setUploadingMedia(null);
                          }
                        }}
                      />
                      <button
                        type="button"
                        disabled={uploadingMedia === "avatar"}
                        onClick={() => avatarFileRef.current?.click()}
                        title="更换社群头像"
                        aria-label="更换社群头像"
                        className="absolute -right-1 -bottom-1 inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-full border border-[var(--e-border)] bg-[var(--e-surface-solid)] text-[var(--e-text-2)] shadow-xs transition hover:text-[var(--e-accent)]"
                      >
                        <Camera className="h-3 w-3" />
                      </button>
                    </div>
                    <span className="text-[12px] text-[var(--e-text-3)]">
                      支持上传封面背景图与社群头像（同步保存至服务端）
                    </span>
                  </div>
                </div>

                {bannerUrlEditOpen && (
                  <div className="flex items-center gap-2 border-t border-[var(--e-border)] bg-[var(--e-surface-solid)] px-3 py-2">
                    <input
                      value={bannerUrlDraft}
                      onChange={(e) => setBannerUrlDraft(e.target.value)}
                      placeholder="粘贴封面图片 URL（https://...）"
                      className="h-8 min-w-0 flex-1 rounded-[8px] border border-[var(--e-border)] bg-[var(--e-surface-soft)] px-2.5 text-[12px] text-[var(--e-text)] outline-none focus:border-[var(--e-accent)]"
                    />
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={async () => {
                        const url = bannerUrlDraft.trim();
                        if (client) {
                          try {
                            await client.cmty.update(currentCosmos.key, { banner: url });
                          } catch (err) {
                            setToast(
                              err instanceof Error ? `保存失败：${err.message}` : "保存封面失败",
                            );
                            return;
                          }
                        }
                        setCosmosList((prev) =>
                          prev.map((c) =>
                            c.key === currentCosmos.key
                              ? { ...c, bannerUrl: url || undefined }
                              : c,
                          ),
                        );
                        setBannerUrlEditOpen(false);
                        setToast(url ? "封面背景已保存" : "已清除封面背景");
                      }}
                    >
                      保存封面
                    </Button>
                  </div>
                )}
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1.5 block text-[12px] font-medium text-[var(--e-text-2)]">
                    {t("manage_cosmos_name")}
                  </span>
                  <input
                    value={cosmosNameDraft}
                    onChange={(e) => setCosmosNameDraft(e.target.value)}
                    className="h-9 w-full rounded-[9px] border border-[var(--e-border)] bg-[var(--e-surface-soft)] px-3 text-[13px] text-[var(--e-text)] outline-none focus:border-[var(--e-accent)]"
                  />
                </label>

                <div>
                  <span className="mb-1.5 block text-[12px] font-medium text-[var(--e-text-2)]">
                    {t("manage_visibility")}
                  </span>
                  <div className="flex h-9 items-center rounded-[9px] border border-[var(--e-border)] bg-[var(--e-surface-soft)] px-3 text-[13px] text-[var(--e-text-2)]">
                    {currentCosmos.vis === "私密"
                      ? t("manage_visibility_private")
                      : t("manage_visibility_public")}
                  </div>
                </div>
              </div>

              <div className="block">
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <span className="text-[12px] font-medium text-[var(--e-text-2)]">社群简介</span>
                  <span className="text-[11px] tabular-nums text-[var(--e-text-3)]">
                    {cosmosDescDraft.length} 字
                  </span>
                </div>
                <div className="relative">
                  <textarea
                    rows={descExpanded ? 10 : 4}
                    value={cosmosDescDraft}
                    onChange={(e) => setCosmosDescDraft(e.target.value)}
                    placeholder="介绍一下这个社群的主题和氛围…"
                    className={`w-full resize-y rounded-[10px] border border-[var(--e-border)] bg-[var(--e-surface-soft)] p-3 pr-10 pb-8 text-[13px] leading-relaxed text-[var(--e-text)] outline-none transition-[min-height] focus:border-[var(--e-accent)] ${
                      descExpanded ? "min-h-[240px]" : "min-h-[108px]"
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setDescExpanded((v) => !v)}
                    title={descExpanded ? "收起简介输入框" : "扩大简介输入框"}
                    aria-label={descExpanded ? "收起简介输入框" : "扩大简介输入框"}
                    className="absolute right-2.5 bottom-2.5 inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[6px] border border-[var(--e-border)] bg-[var(--e-surface-solid)] text-[var(--e-text-3)] shadow-xs transition hover:border-[var(--e-accent)]/50 hover:text-[var(--e-accent)]"
                  >
                    {descExpanded ? (
                      <Minimize2 className="h-3.5 w-3.5" />
                    ) : (
                      <Maximize2 className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-[11.5px] text-[var(--e-text-3)]">
                  下方各项开关均为点击后即时生效；修改名称或简介后点保存即可同步
                </span>
                <Button
                  variant={isGeneralDirty ? "primary" : "soft"}
                  size="sm"
                  disabled={!isGeneralDirty || savingGeneral}
                  onClick={() => void saveGeneral()}
                >
                  {savingGeneral
                    ? t("common_saving")
                    : isGeneralDirty
                      ? t("manage_save_basic")
                      : t("common_synced")}
                </Button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[var(--e-border)] bg-[var(--e-surface-soft)] px-3.5 py-2.5">
                <div>
                  <div className="text-[12.5px] font-medium text-[var(--e-text)]">
                    {t("manage_access_rule")}
                  </div>
                  <div className="text-[11px] text-[var(--e-text-3)]">
                    点击即时生效，控制新成员加入该社群的准入规则
                  </div>
                </div>
                <SegmentedControl<"open" | "apply" | "invite">
                  value={accessRuleDraft}
                  onChange={async (next) => {
                    const prev = accessRuleDraft;
                    setAccessRuleDraft(next);
                    if (client) {
                      try {
                        await client.cmty.updateSettingsList(currentCosmos.key, [
                          { settingKey: "access_rule", settingValue: next },
                        ]);
                      } catch (err) {
                        setAccessRuleDraft(prev);
                        setToast(
                          err instanceof Error ? `入群方式更新失败：${err.message}` : "更新失败",
                        );
                        return;
                      }
                    }
                    setCosmosList((list) =>
                      list.map((c) =>
                        c.key === currentCosmos.key ? { ...c, accessRule: next } : c,
                      ),
                    );
                    setToast("入群方式已更新");
                  }}
                  options={[
                    { value: "open", label: t("manage_access_open") },
                    { value: "apply", label: t("manage_access_apply") },
                    { value: "invite", label: t("manage_access_invite") },
                  ]}
                />
              </div>

              <div className="divide-y divide-[var(--e-border-subtle)] rounded-[12px] border border-[var(--e-border)] bg-[var(--e-surface-soft)] px-4">
                <div className="flex items-center justify-between gap-3 py-3">
                  <div>
                    <div className="text-[13px] font-medium text-[var(--e-text)]">
                      {t("manage_allow_add_friend")}
                    </div>
                    <div className="text-[11.5px] text-[var(--e-text-3)]">
                      关闭后，成员名片中的「加好友」按钮将被禁用
                    </div>
                  </div>
                  <Switch
                    checked={allowAddFriend}
                    onChange={async (next) => {
                      setAllowAddFriend(next);
                      if (client) {
                        try {
                          await client.cmty.updateSettingsList(currentCosmos.key, [
                            { settingKey: "allow_add_friend", settingValue: String(next) },
                          ]);
                          setToast(next ? "已允许社群成员互加好友" : "已关闭社群成员互加好友");
                        } catch (err) {
                          setAllowAddFriend(!next);
                          setToast(err instanceof Error ? `设置失败：${err.message}` : "更新失败");
                        }
                      }
                    }}
                    label="允许社群成员互加好友"
                  />
                </div>
                <div className="flex items-center justify-between gap-3 py-3">
                  <div>
                    <div className="text-[13px] font-medium text-[var(--e-text)]">
                      {t("manage_allow_private_chat")}
                    </div>
                    <div className="text-[11.5px] text-[var(--e-text-3)]">
                      关闭后，非好友成员在任意共同社群都无法直接私聊；开启仅表示本社群不阻拦，对方隐私设置仍可拒绝
                    </div>
                  </div>
                  <Switch
                    checked={allowPrivateChat}
                    onChange={async (next) => {
                      setAllowPrivateChat(next);
                      if (client) {
                        try {
                          await client.cmty.updateSettingsList(currentCosmos.key, [
                            { settingKey: "allow_private_chat", settingValue: String(next) },
                          ]);
                          setToast(next ? "已允许社群成员发起私聊" : "已关闭社群成员直接私聊");
                        } catch (err) {
                          setAllowPrivateChat(!next);
                          setToast(err instanceof Error ? `设置失败：${err.message}` : "更新失败");
                        }
                      }
                    }}
                    label="允许社群成员发起私聊"
                  />
                </div>
              </div>

              {isOwner && (
                <div className="rounded-[12px] border border-[var(--e-border)] bg-[var(--e-danger-soft)] p-4">
                  <div className="text-[13px] font-semibold text-[var(--e-danger)]">社群主高危操作</div>
                  <p className="mt-1 text-[12px] text-[var(--e-text-2)]">
                    仅社群主可见。转让社群主或解散社群均需要二次确认。
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button variant="ghost" size="sm" onClick={() => setDangerAction("transfer")}>
                      转让社群主
                    </Button>
                    <Button variant="danger" size="sm" onClick={() => setDangerAction("dissolve")}>
                      解散当前社群
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 频道与分组 */}
          {tab === "channels" && canManageChannels && (
            <div className="space-y-4">
              <div className="rounded-[14px] border border-[var(--e-border)] bg-[var(--e-surface-soft)] p-3.5">
                <div className="mb-2.5 flex items-center justify-between">
                  <span className="text-[12.5px] font-semibold text-[var(--e-text)]">
                    频道分组（{groups.length}）
                  </span>
                  <span className="text-[11px] text-[var(--e-text-3)]">
                    仅空分组可删除，支持直接改名
                  </span>
                </div>

                {groups.length === 0 ? (
                  <p className="py-2 text-[12px] text-[var(--e-text-3)]">
                    当前还没有频道分组，请先在下方输入名称新建一个分组。
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {groups.map((g, gIdx) => {
                      const chCount = channels.filter((c) => c.groupId === g.id).length;
                      const isEditing = editingGroupId === g.id;
                      return (
                        <div
                          key={g.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[var(--e-border)] bg-[var(--e-surface-solid)] px-3 py-2 text-[12.5px]"
                        >
                          {isEditing ? (
                            <div className="flex flex-1 items-center gap-1.5">
                              <input
                                value={editingGroupName}
                                onChange={(e) => setEditingGroupName(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") void saveGroupRename(g.id);
                                  if (e.key === "Escape") setEditingGroupId(null);
                                }}
                                autoFocus
                                className="h-7 flex-1 rounded-[7px] border border-[var(--e-accent)] bg-[var(--e-surface-soft)] px-2.5 text-[12.5px] text-[var(--e-text)] outline-none"
                              />
                              <Button
                                variant="primary"
                                size="sm"
                                onClick={() => void saveGroupRename(g.id)}
                              >
                                <Check className="h-3.5 w-3.5" />
                                保存
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => setEditingGroupId(null)}
                              >
                                取消
                              </Button>
                            </div>
                          ) : (
                            <>
                              <div className="flex min-w-0 items-center gap-2">
                                <span className="truncate font-semibold text-[var(--e-text)]">
                                  {g.name}
                                </span>
                                <span className="shrink-0 text-[11px] text-[var(--e-text-3)]">
                                  {chCount} 个频道
                                </span>
                              </div>
                              <div className="flex shrink-0 items-center gap-1">
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  disabled={gIdx === 0}
                                  aria-label="上移分组"
                                  onClick={() => void moveGroup(gIdx, -1)}
                                  className="px-1.5"
                                >
                                  <ArrowUp className="h-3 w-3" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  disabled={gIdx === groups.length - 1}
                                  aria-label="下移分组"
                                  onClick={() => void moveGroup(gIdx, 1)}
                                  className="px-1.5"
                                >
                                  <ArrowDown className="h-3 w-3" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => {
                                    setEditingGroupId(g.id);
                                    setEditingGroupName(g.name);
                                  }}
                                >
                                  <Pencil className="h-3 w-3" />
                                  改名
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  disabled={chCount > 0}
                                  title={chCount > 0 ? "请先移走或删除该分组下的频道" : "删除空分组"}
                                  onClick={() => void deleteGroup(g.id)}
                                >
                                  <Trash2 className="h-3.5 w-3.5 text-[var(--e-danger)]" />
                                  删除
                                </Button>
                              </div>
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="mt-3 flex gap-2">
                  <input
                    value={newGroupName}
                    onChange={(e) => setNewGroupName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") void addGroup();
                    }}
                    placeholder="输入新分组名称…"
                    className="h-8 flex-1 rounded-[8px] border border-[var(--e-border)] bg-[var(--e-surface-solid)] px-2.5 text-[12.5px] text-[var(--e-text)] outline-none focus:border-[var(--e-accent)]"
                  />
                  <Button variant="soft" size="sm" onClick={() => void addGroup()}>
                    <Plus className="h-3.5 w-3.5" />
                    新建分组
                  </Button>
                </div>
              </div>

              <div className="rounded-[14px] border border-[var(--e-border)] bg-[var(--e-surface-soft)] p-3.5">
                <div className="mb-2.5 text-[12.5px] font-semibold text-[var(--e-text)]">新建频道</div>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  <input
                    value={newChName}
                    onChange={(e) => setNewChName(e.target.value)}
                    placeholder="频道名称（无需输入 #）"
                    className="h-8 rounded-[8px] border border-[var(--e-border)] bg-[var(--e-surface-solid)] px-2.5 text-[12.5px] text-[var(--e-text)] outline-none focus:border-[var(--e-accent)]"
                  />
                  <select
                    value={newChGroupId}
                    onChange={(e) => setNewChGroupId(e.target.value)}
                    className="h-8 rounded-[8px] border border-[var(--e-border)] bg-[var(--e-surface-solid)] px-2.5 text-[12.5px] text-[var(--e-text)] outline-none"
                  >
                    {groups.map((g) => (
                      <option key={g.id} value={g.id}>
                        分组：{g.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-3 text-[12px] text-[var(--e-text-2)]">
                    <SegmentedControl
                      value={newChType}
                      onChange={setNewChType}
                      options={[
                        { value: "text", label: "文字频道" },
                        { value: "voice", label: "语音频道" },
                      ]}
                    />
                    <label className="inline-flex items-center gap-1.5">
                      <Switch
                        checked={newChPrivate}
                        onChange={setNewChPrivate}
                        label="私有频道"
                      />
                      私有频道
                    </label>
                    <SegmentedControl
                      value={newChSpeakMode}
                      onChange={setNewChSpeakMode}
                      options={[
                        { value: "all", label: "全员发言" },
                        { value: "admin_only", label: "全员禁言" },
                      ]}
                    />
                  </div>
                  <Button variant="primary" size="sm" onClick={() => void addChannel()}>
                    <Plus className="h-3.5 w-3.5" />
                    创建频道
                  </Button>
                </div>
              </div>

              <div className="space-y-2.5">
                {channels.map((ch) => {
                  const grantMode = grantModeByCh[ch.id] ?? "role";
                  const defaultRole = roles.find((r) => r.code !== "owner")?.code ?? "admin";
                  const defaultTarget = grantMode === "role" ? defaultRole : members[0]?.id ?? "";
                  const grantTarget = grantTargetByCh[ch.id] ?? defaultTarget;
                  const isEditingCh = editingChannelId === ch.id;

                  return (
                    <div
                      key={ch.id}
                      className="rounded-[12px] border border-[var(--e-border)] bg-[var(--e-surface-solid)] p-3.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex min-w-0 flex-1 items-center gap-1.5 text-[13px] font-semibold text-[var(--e-text)]">
                          {ch.isPrivate && <Lock className="h-3.5 w-3.5 shrink-0 text-[var(--e-accent)]" />}
                          {ch.channelType === "voice" && (
                            <Mic className="h-3.5 w-3.5 shrink-0 text-[var(--e-success)]" />
                          )}
                          {isEditingCh ? (
                            <div className="flex items-center gap-1">
                              <input
                                value={editingChannelName}
                                onChange={(e) => setEditingChannelName(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") void saveChannelRename(ch.id);
                                  if (e.key === "Escape") setEditingChannelId(null);
                                }}
                                autoFocus
                                className="h-7 w-36 rounded-[6px] border border-[var(--e-accent)] bg-[var(--e-surface-soft)] px-2 text-[12.5px] font-normal text-[var(--e-text)] outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => void saveChannelRename(ch.id)}
                                aria-label="保存频道名"
                                className="cursor-pointer text-[var(--e-accent)]"
                              >
                                <Check className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingChannelId(null)}
                                aria-label="取消"
                                className="cursor-pointer text-[var(--e-text-3)]"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          ) : (
                            <>
                              <span className="truncate">
                                {ch.channelType === "voice" ? ch.name : `#${ch.name}`}
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingChannelId(ch.id);
                                  setEditingChannelName(ch.name);
                                }}
                                aria-label={`重命名频道 ${ch.name}`}
                                className="shrink-0 cursor-pointer text-[var(--e-text-3)] hover:text-[var(--e-accent)]"
                              >
                                <Pencil className="h-3 w-3" />
                              </button>
                            </>
                          )}
                        </div>

                        <div className="flex shrink-0 flex-wrap items-center gap-2">
                          {groups.length > 1 && (
                            <select
                              aria-label="调整频道所属分组"
                              value={ch.groupId}
                              onChange={(e) => void moveChannelGroup(ch.id, e.target.value)}
                              className="h-7 w-[132px] truncate rounded-[7px] border border-[var(--e-border)] bg-[var(--e-surface-soft)] px-2.5 text-[11.5px] text-[var(--e-text-2)] outline-none focus:border-[var(--e-accent)]"
                            >
                              {groups.map((g) => (
                                <option key={g.id} value={g.id}>
                                  {g.name}
                                </option>
                              ))}
                            </select>
                          )}
                          <span
                            title="频道可见性在创建时确定"
                            className={`inline-flex h-7 w-[48px] items-center justify-center rounded-[7px] text-[11.5px] font-medium ${
                              ch.isPrivate
                                ? "bg-[var(--e-active)] text-[var(--e-accent)]"
                                : "bg-[var(--e-surface-soft)] text-[var(--e-text-2)]"
                            }`}
                          >
                            {ch.isPrivate ? "私有" : "公开"}
                          </span>
                          <SegmentedControl
                            value={ch.speakMode}
                            onChange={(v) => {
                              if (client) {
                                void client.cmch
                                  .updateChannel(ch.id, { muteAll: v === "admin_only" })
                                  .catch((err) =>
                                    setToast(
                                      err instanceof Error ? `更新失败：${err.message}` : "更新频道失败",
                                    ),
                                  );
                              }
                              setChannels((prev) =>
                                prev.map((item) =>
                                  item.id === ch.id ? { ...item, speakMode: v } : item,
                                ),
                              );
                            }}
                            options={[
                              { value: "all", label: "全员" },
                              { value: "admin_only", label: "全员禁言" },
                            ]}
                          />
                          {ch.channelType === "voice" ? (
                            <span className="inline-flex h-7 w-[74px] items-center justify-center gap-1 rounded-[8px] bg-[var(--e-success-soft)] text-[11.5px] font-medium text-[var(--e-success)]">
                              <Mic className="h-3 w-3" />
                              语音房
                            </span>
                          ) : (
                            <Button
                              variant={ch.articleEnabled ? "soft" : "ghost"}
                              size="sm"
                              className="w-[74px] justify-center"
                              onClick={async () => {
                                const nextEnabled = !ch.articleEnabled;
                                if (client) {
                                  try {
                                    await client.cmch.setArticleChannel(ch.id, {
                                      requestId: createRequestId("art_ch"),
                                      enabled: nextEnabled,
                                    });
                                  } catch (err) {
                                    setToast(
                                      err instanceof Error
                                        ? `频道帖开关更新失败：${err.message}`
                                        : "频道帖开关更新失败",
                                    );
                                    return;
                                  }
                                }
                                setChannels((prev) =>
                                  prev.map((item) =>
                                    item.id === ch.id
                                      ? { ...item, articleEnabled: nextEnabled }
                                      : item,
                                  ),
                                );
                                setToast(
                                  nextEnabled
                                    ? `已为 #${ch.name} 开通频道帖`
                                    : `已关闭 #${ch.name} 频道帖`,
                                );
                              }}
                            >
                              {ch.articleEnabled ? "已开帖子" : "开通帖子"}
                            </Button>
                          )}
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => void openChannelPermissions({ id: ch.id, name: ch.name })}
                          >
                            <Shield className="h-3 w-3" />
                            <span>权限</span>
                          </Button>
                          {channels.length > 1 && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={async () => {
                                if (client) {
                                  try {
                                    await client.cmch.deleteChannel(ch.id);
                                  } catch (err) {
                                    setToast(
                                      err instanceof Error ? `删除失败：${err.message}` : "删除频道失败",
                                    );
                                    return;
                                  }
                                }
                                setChannels((prev) => prev.filter((item) => item.id !== ch.id));
                                setToast(`已删除频道 #${ch.name}`);
                              }}
                            >
                              <Trash2 className="h-3.5 w-3.5 text-[var(--e-danger)]" />
                            </Button>
                          )}
                        </div>
                      </div>

                      {ch.isPrivate && (
                        <div className="mt-3 rounded-[10px] border border-[var(--e-border-subtle)] bg-[var(--e-surface-soft)] p-2.5">
                          <div className="mb-2 text-[11.5px] font-medium text-[var(--e-text-2)]">
                            私有频道访问授权（社群主默认可见）
                          </div>
                          <div className="mb-2 flex flex-wrap gap-1.5">
                            {ch.access.length === 0 ? (
                              <span className="text-[11.5px] text-[var(--e-text-3)]">
                                尚未额外授权任何角色或成员
                              </span>
                            ) : (
                              ch.access.map((grant) => {
                                const label =
                                  grant.type === "role"
                                    ? `角色：${roles.find((r) => r.code === grant.id || r.serverCode === grant.id)?.name ?? grant.id}`
                                    : `成员：${members.find((m) => m.id === grant.id)?.name ?? grant.id}`;
                                return (
                                  <span
                                    key={`${grant.type}_${grant.id}`}
                                    className="inline-flex items-center gap-1 rounded-[7px] bg-[var(--e-accent-soft)] px-2 py-0.5 text-[11.5px] font-medium text-[var(--e-accent)]"
                                  >
                                    {label}
                                    <button
                                      type="button"
                                      onClick={() => void removeChannelGrant(ch.id, grant.type, grant.id)}
                                      aria-label={`撤销 ${label}`}
                                      className="cursor-pointer"
                                    >
                                      <X className="h-3 w-3" />
                                    </button>
                                  </span>
                                );
                              })
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <SegmentedControl
                              value={grantMode}
                              onChange={(v) => {
                                setGrantModeByCh((prev) => ({ ...prev, [ch.id]: v }));
                                setGrantTargetByCh((prev) => ({
                                  ...prev,
                                  [ch.id]: v === "role" ? defaultRole : members[0]?.id ?? "",
                                }));
                              }}
                              options={[
                                { value: "role", label: "按角色" },
                                { value: "user", label: "按成员" },
                              ]}
                            />
                            <select
                              value={grantTarget}
                              onChange={(e) =>
                                setGrantTargetByCh((prev) => ({ ...prev, [ch.id]: e.target.value }))
                              }
                              className="h-8 rounded-[8px] border border-[var(--e-border)] bg-[var(--e-surface-solid)] px-2 text-[12px] text-[var(--e-text)]"
                            >
                              {grantMode === "role"
                                ? roles
                                    .filter((r) => r.code !== "owner")
                                    .map((r) => (
                                      <option key={r.code} value={r.code}>
                                        {r.name}
                                      </option>
                                    ))
                                : members.map((m) => (
                                    <option key={m.id} value={m.id}>
                                      {m.name}
                                    </option>
                                  ))}
                            </select>
                            <Button variant="soft" size="sm" onClick={() => void addChannelGrant(ch.id)}>
                              <Plus className="h-3.5 w-3.5" />
                              授权
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* 角色与权限（支持重命名与删除自定义角色） */}
          {tab === "roles" && canManageRoles && selectedRole && (
            <div className="grid gap-4 sm:grid-cols-[210px_1fr]">
              <div className="space-y-2">
                {roles.map((r, rIdx) => (
                  <div
                    key={r.code}
                    className={`flex w-full items-center justify-between gap-1 rounded-[9px] px-2.5 py-1.5 transition-colors ${
                      selectedRole.code === r.code
                        ? "bg-[var(--e-accent-soft)] text-[var(--e-accent)]"
                        : "bg-[var(--e-surface-soft)] text-[var(--e-text-2)] hover:text-[var(--e-text)]"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedRoleCode(r.code);
                        setIsRenamingRole(false);
                      }}
                      className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 py-0.5 text-left text-[12.5px] font-medium"
                    >
                      <Shield className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{r.name}</span>
                    </button>
                    {r.locked ? (
                      <Lock className="h-3 w-3 shrink-0 opacity-60" />
                    ) : (
                      <div className="flex shrink-0 items-center gap-0.5">
                        <button
                          type="button"
                          aria-label="提高角色优先级"
                          disabled={rIdx === 0 || Boolean(roles[rIdx - 1]?.locked)}
                          onClick={() => void moveRole(rIdx, -1)}
                          className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded hover:bg-[var(--e-hover)] disabled:opacity-30"
                        >
                          <ArrowUp className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          aria-label="降低角色优先级"
                          disabled={rIdx === roles.length - 1 || Boolean(roles[rIdx + 1]?.locked)}
                          onClick={() => void moveRole(rIdx, 1)}
                          className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded hover:bg-[var(--e-hover)] disabled:opacity-30"
                        >
                          <ArrowDown className="h-3 w-3" />
                        </button>
                      </div>
                    )}
                  </div>
                ))}
                <div className="flex gap-1.5 pt-2">
                  <input
                    value={newRoleName}
                    onChange={(e) => setNewRoleName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") void addRole();
                    }}
                    placeholder="新角色名…"
                    className="h-8 min-w-0 flex-1 rounded-[8px] border border-[var(--e-border)] bg-[var(--e-surface-soft)] px-2 text-[12px] text-[var(--e-text)] outline-none focus:border-[var(--e-accent)]"
                  />
                  <Button variant="soft" size="sm" onClick={() => void addRole()}>
                    +
                  </Button>
                </div>
              </div>

              <div className="rounded-[14px] border border-[var(--e-border)] bg-[var(--e-surface-soft)] p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  {isRenamingRole && !selectedRole.locked ? (
                    <div className="flex items-center gap-1.5">
                      <input
                        value={editingRoleName}
                        onChange={(e) => setEditingRoleName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") void saveRoleRename(selectedRole);
                          if (e.key === "Escape") setIsRenamingRole(false);
                        }}
                        autoFocus
                        className="h-7 w-40 rounded-[7px] border border-[var(--e-accent)] bg-[var(--e-surface-solid)] px-2 text-[13px] text-[var(--e-text)] outline-none"
                      />
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => void saveRoleRename(selectedRole)}
                      >
                        保存
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => setIsRenamingRole(false)}>
                        取消
                      </Button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      <span className="text-[13.5px] font-semibold text-[var(--e-text)]">
                        {selectedRole.name} · 权限配置
                      </span>
                      {!selectedRole.locked && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingRoleName(selectedRole.name);
                            setIsRenamingRole(true);
                          }}
                          aria-label="重命名角色"
                          className="inline-flex cursor-pointer items-center gap-1 rounded-[6px] px-1.5 py-0.5 text-[11.5px] text-[var(--e-text-3)] hover:bg-[var(--e-hover)] hover:text-[var(--e-accent)]"
                        >
                          <Pencil className="h-3 w-3" />
                          改名
                        </button>
                      )}
                    </div>
                  )}

                  {selectedRole.locked ? (
                    <span className="text-[11.5px] text-[var(--e-text-3)]">社群主权限已锁定</span>
                  ) : (
                    !selectedRole.isSystem && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => void deleteCustomRole(selectedRole)}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-[var(--e-danger)]" />
                        删除角色
                      </Button>
                    )
                  )}
                </div>

                <div className="divide-y divide-[var(--e-border-subtle)]">
                  {PERMISSION_LABELS.map((item) => (
                    <div key={item.code} className="flex items-center justify-between gap-3 py-2.5">
                      <div>
                        <div className="text-[13px] font-medium text-[var(--e-text)]">
                          {item.label}
                        </div>
                        <div className="text-[11.5px] text-[var(--e-text-3)]">{item.desc}</div>
                      </div>
                      <Switch
                        checked={selectedRole.permissions.includes(item.code)}
                        disabled={selectedRole.locked}
                        onChange={() => void toggleRolePermission(selectedRole, item.code)}
                        label={item.label}
                      />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* 帖子管理与审核（按频道服务端游标分页 + 状态筛选） */}
          {tab === "posts" && canManagePosts && (
            <ManagePostsPanel channels={channels} activeChannelId={activeChannelId} />
          )}

          {/* 成员管理（面向万人社群：服务端搜索、状态筛选、分页跳页、角色分配与防误触处罚） */}
          {tab === "members" && (canManageRoles || canApproveJoin || isOwner) && (
            <ManageMembersPanel
              communityId={currentCosmos.key}
              ownerId={currentCosmos.ownerId}
              isOwner={isOwner}
              roles={roles}
              canManageRoles={canManageRoles}
              canModerate={canManageRoles || canApproveJoin || isOwner}
            />
          )}

          {/* 风控与审批（按 ID 快捷处置 + 独立分页的入宇审批、封禁名单、禁言名单） */}
          {tab === "safety" && (canApproveJoin || canManageRoles || isOwner) && (
            <ManageSafetyPanel
              communityId={currentCosmos.key}
              communityName={currentCosmos.name}
              canApproveJoin={canApproveJoin}
              canModerate={canManageRoles || canApproveJoin || isOwner}
            />
          )}

          {/* 全社群邀请链接管理 */}
          {tab === "invites" && (canManageChannels || isOwner) && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[var(--e-border)] bg-[var(--e-surface-soft)] px-4 py-3">
                <div>
                  <div className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--e-text)]">
                    <Link2 className="h-3.5 w-3.5 text-[var(--e-accent)]" />
                    社群邀请链接（{communityInvites.length}）
                  </div>
                  <div className="text-[11.5px] text-[var(--e-text-3)]">
                    管理所有成员签发的社群邀请码，可紧急一键暂停或单条失效
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={async () => {
                      if (!client) return;
                      setInvitesLoading(true);
                      try {
                        const list = await client.cmty.listInvites(currentCosmos.key);
                        setCommunityInvites(list ?? []);
                      } finally {
                        setInvitesLoading(false);
                      }
                    }}
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${invitesLoading ? "animate-spin" : ""}`} />
                    <span>刷新</span>
                  </Button>
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={async () => {
                      if (!client) return;
                      try {
                        await client.cmty.pauseInvites(currentCosmos.key);
                        setToast("已暂停当前社群全部有效邀请链接");
                        const list = await client.cmty.listInvites(currentCosmos.key);
                        setCommunityInvites(list ?? []);
                      } catch (err) {
                        setToast(err instanceof Error ? `暂停失败：${err.message}` : "暂停失败");
                      }
                    }}
                  >
                    <PauseCircle className="h-3.5 w-3.5" />
                    <span>全部暂停</span>
                  </Button>
                </div>
              </div>

              {invitesLoading ? (
                <div className="space-y-2">
                  <div className="h-14 animate-pulse rounded-[12px] bg-[var(--e-subtle)]" />
                  <div className="h-14 animate-pulse rounded-[12px] bg-[var(--e-subtle)]" />
                </div>
              ) : communityInvites.length === 0 ? (
                <div className="rounded-[12px] border border-[var(--e-border)] bg-[var(--e-surface-solid)] p-6 text-center text-[12.5px] text-[var(--e-text-3)]">
                  当前社群还没有签发过邀请链接，可在顶栏点击「邀请」生成。
                </div>
              ) : (
                <div className="divide-y divide-[var(--e-border-subtle)] rounded-[12px] border border-[var(--e-border)] bg-[var(--e-surface-solid)]">
                  {communityInvites.map((inv) => (
                    <div
                      key={inv.bizCode}
                      className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-3"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[13px] font-semibold text-[var(--e-text)]">
                            {inv.bizCode}
                          </span>
                          {inv.paused ? (
                            <span className="rounded bg-[rgba(217,119,6,0.12)] px-1.5 py-0.5 text-[10px] font-medium text-[#b45309]">
                              已暂停
                            </span>
                          ) : inv.status === 0 ? (
                            <span className="rounded bg-[var(--e-success-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--e-success)]">
                              有效
                            </span>
                          ) : (
                            <span className="rounded bg-[var(--e-surface-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--e-text-3)]">
                              已失效
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 text-[11.5px] text-[var(--e-text-3)]">
                          已用 {inv.currentUseCount} /{" "}
                          {inv.maxUseCount > 0 ? inv.maxUseCount : "不限"} · 创建人：
                          {inv.creatorUserId}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {inv.status === 0 && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={async () => {
                              if (!client) return;
                              try {
                                await client.cmty.disableInvite(currentCosmos.key, inv.bizCode);
                                setCommunityInvites((prev) =>
                                  prev.map((x) =>
                                    x.bizCode === inv.bizCode ? { ...x, status: 1 } : x,
                                  ),
                                );
                                setToast(`已停用邀请码 ${inv.bizCode}`);
                              } catch (err) {
                                setToast(err instanceof Error ? `停用失败：${err.message}` : "停用失败");
                              }
                            }}
                          >
                            停用
                          </Button>
                        )}
                        <Button
                          variant="danger"
                          size="sm"
                          onClick={async () => {
                            if (!client) return;
                            try {
                              await client.cmty.deleteInvite(currentCosmos.key, inv.bizCode);
                              setCommunityInvites((prev) =>
                                prev.filter((x) => x.bizCode !== inv.bizCode),
                              );
                              setToast(`已删除邀请码 ${inv.bizCode}`);
                            } catch (err) {
                              setToast(err instanceof Error ? `删除失败：${err.message}` : "删除失败");
                            }
                          }}
                        >
                          删除
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
          </div>
        </div>
      </Dialog>

      <Dialog
        open={Boolean(channelPermTarget)}
        onClose={() => setChannelPermTarget(null)}
        title={channelPermTarget ? `单频道权限覆盖 · #${channelPermTarget.name}` : "单频道权限覆盖"}
        subtitle="针对当前频道为指定角色覆盖权限（不影响其他频道）"
        size="md"
        footer={
          <Button variant="primary" onClick={() => setChannelPermTarget(null)}>
            完成
          </Button>
        }
      >
        <div className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {roles
              .filter((r) => !r.locked)
              .map((r) => (
                <button
                  key={r.code}
                  type="button"
                  onClick={() => setChannelPermRoleCode(r.code)}
                  className={`cursor-pointer rounded-full px-3 py-1 text-[12px] font-medium transition ${
                    channelPermRoleCode === r.code
                      ? "bg-[var(--e-accent)] text-white"
                      : "bg-[var(--e-surface-soft)] text-[var(--e-text-2)] hover:text-[var(--e-text)]"
                  }`}
                >
                  {r.name}
                </button>
              ))}
          </div>
          {channelPermLoading ? (
            <div className="py-6 text-center text-[12.5px] text-[var(--e-text-3)]">
              正在读取该频道权限覆盖…
            </div>
          ) : (() => {
              const targetRole = roles.find((r) => r.code === channelPermRoleCode);
              if (!targetRole) return null;
              const serverCode = targetRole.serverCode || targetRole.code;
              const enabledKeys = channelPermMap[serverCode] ?? [];
              return (
                <div className="divide-y divide-[var(--e-border-subtle)] rounded-[12px] border border-[var(--e-border)] bg-[var(--e-surface-solid)] px-3.5">
                  {PERMISSION_LABELS.map((item) => (
                    <div key={item.code} className="flex items-center justify-between gap-3 py-2.5">
                      <div>
                        <div className="text-[13px] font-medium text-[var(--e-text)]">
                          {item.label}
                        </div>
                        <div className="text-[11.5px] text-[var(--e-text-3)]">{item.desc}</div>
                      </div>
                      <Switch
                        checked={enabledKeys.includes(item.code)}
                        onChange={() => void toggleChannelRolePermission(targetRole, item.code)}
                        label={item.label}
                      />
                    </div>
                  ))}
                </div>
              );
            })()}
        </div>
      </Dialog>

      <Dialog
        open={Boolean(dangerAction)}
        onClose={() => setDangerAction(null)}
        title={dangerAction === "transfer" ? "转让社群主" : "确认解散社群"}
        subtitle={
          dangerAction === "transfer"
            ? "转让后你将变更为普通管理员，对方将拥有最高治理权。"
            : "解散后该社群将从列表移除，请谨慎操作。"
        }
        size="sm"
        footer={
          <>
            <Button variant="ghost" disabled={dangerSubmitting} onClick={() => setDangerAction(null)}>
              取消
            </Button>
            <Button variant="danger" disabled={dangerSubmitting} onClick={() => void confirmDanger()}>
              {dangerSubmitting
                ? dangerAction === "transfer"
                  ? "转让中…"
                  : "解散中…"
                : dangerAction === "transfer"
                  ? "确认转让"
                  : "确认解散"}
            </Button>
          </>
        }
      >
        {dangerAction === "transfer" ? (
          <label className="block">
            <span className="mb-1.5 block text-[12px] text-[var(--e-text-2)]">选择接任成员</span>
            <select
              value={transferTargetId}
              onChange={(e) => setTransferTargetId(e.target.value)}
              className="h-9 w-full rounded-[9px] border border-[var(--e-border)] bg-[var(--e-surface-soft)] px-3 text-[13px] text-[var(--e-text)]"
            >
              {members
                .filter((m) => m.roleCode !== "owner")
                .map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
            </select>
          </label>
        ) : (
          <p className="text-[13px] leading-relaxed text-[var(--e-text-2)]">
            确认要解散「{currentCosmos.name}」吗？
          </p>
        )}
      </Dialog>
    </>
  );
}
