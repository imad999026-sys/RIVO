import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Award,
  CheckCircle2,
  Edit3,
  FileText,
  Lock,
  Plus,
  Search,
  Shield,
  ToggleLeft,
  ToggleRight,
  UserCheck,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { RectangularBatchPlaque } from './BatchCrestArtwork';
import type {
  AdminAuditLog,
  AdminRole,
  BatchDefinitionRecord,
  BatchManagementPermissionGrant,
  EffectiveBatchPermissions,
  ProfileBatchCategory,
  ProfileBatchRarity,
  ProfileBatchRecord,
} from '../types/rivo';

type BatchAdminTab = 'CATALOG' | 'ASSIGN' | 'PERMISSIONS' | 'AUDIT';

interface StaffRow {
  uid: string;
  rivoId: string;
  username: string;
  email: string;
  avatarUrl: string;
  adminRole: AdminRole;
  permissions: BatchManagementPermissionGrant | null;
}

interface AdminUserItem {
  uid: string;
  rivoId: string;
  username: string;
  email: string;
  vipLevel: number;
  adminRole: AdminRole | null;
}

const CATEGORY_LABELS: Record<ProfileBatchCategory, string> = {
  ACHIEVEMENT: 'Achievement',
  OFFICIAL_ROLE: 'Official Role',
  VIP: 'VIP',
  SPECIAL: 'Special',
};

export function AdminBatchManagement({ adminRole }: { adminRole: AdminRole }) {
  const [tab, setTab] = useState<BatchAdminTab>('CATALOG');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [definitions, setDefinitions] = useState<BatchDefinitionRecord[]>([]);
  const [myPermissions, setMyPermissions] = useState<EffectiveBatchPermissions>({
    canView: true,
    canCreate: false,
    canEdit: false,
    canToggle: false,
    canAssign: false,
    canManagePermissions: false,
  });
  const [staffUsers, setStaffUsers] = useState<StaffRow[]>([]);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLog[]>([]);

  // Catalog filter
  const [catFilter, setCatFilter] = useState<'ALL' | ProfileBatchCategory>('ALL');
  const [catalogSearch, setCatalogSearch] = useState('');

  // Create / Edit modal state
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editingDef, setEditingDef] = useState<BatchDefinitionRecord | null>(null);
  const [formName, setFormName] = useState('');
  const [formCategory, setFormCategory] = useState<ProfileBatchCategory>('SPECIAL');
  const [formRarity, setFormRarity] = useState<ProfileBatchRarity>('EPIC');
  const [formDescription, setFormDescription] = useState('');
  const [formRequirement, setFormRequirement] = useState('');

  // Assign / Revoke user lookup state
  const [allUsers, setAllUsers] = useState<AdminUserItem[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [selectedUserUid, setSelectedUserUid] = useState<string>('');
  const [targetUserBatches, setTargetUserBatches] = useState<ProfileBatchRecord[]>([]);
  const [targetUserInfo, setTargetUserInfo] = useState<{
    uid: string;
    rivoId: string;
    username: string;
    vipLevel: number;
    adminRole: AdminRole | null;
  } | null>(null);
  const [assignReason, setAssignReason] = useState('');

  // Delegated permission drafts (Super Admin)
  const [permDrafts, setPermDrafts] = useState<
    Record<string, { canCreate: boolean; canEdit: boolean; canToggle: boolean; canAssign: boolean }>
  >({});

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ov, usersRes] = await Promise.all([
        apiRequest<{
          definitions: BatchDefinitionRecord[];
          myPermissions: EffectiveBatchPermissions;
          staffUsers: StaffRow[];
          auditLogs: AdminAuditLog[];
        }>('/api/admin/batches/overview'),
        apiRequest<{ users: AdminUserItem[] }>('/api/admin/users').catch(() => ({ users: [] })),
      ]);
      setDefinitions(ov.definitions || []);
      setMyPermissions(ov.myPermissions);
      setStaffUsers(ov.staffUsers || []);
      setAuditLogs(ov.auditLogs || []);
      setAllUsers(usersRes.users || []);

      const drafts: Record<
        string,
        { canCreate: boolean; canEdit: boolean; canToggle: boolean; canAssign: boolean }
      > = {};
      for (const s of ov.staffUsers || []) {
        drafts[s.uid] = {
          canCreate: Boolean(s.permissions?.canCreate),
          canEdit: Boolean(s.permissions?.canEdit),
          canToggle: Boolean(s.permissions?.canToggle),
          canAssign: Boolean(s.permissions?.canAssign),
        };
      }
      setPermDrafts(drafts);
    } catch (err: any) {
      setError(err.message || 'Could not load Batch Management overview.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const loadTargetUserBatches = useCallback(async (uid: string) => {
    if (!uid) {
      setTargetUserBatches([]);
      setTargetUserInfo(null);
      return;
    }
    try {
      const res = await apiRequest<{
        user: {
          uid: string;
          rivoId: string;
          username: string;
          vipLevel: number;
          adminRole: AdminRole | null;
        };
        batches: ProfileBatchRecord[];
      }>(`/api/admin/batches/user/${encodeURIComponent(uid)}`);
      setTargetUserInfo(res.user);
      setTargetUserBatches(res.batches || []);
    } catch (err: any) {
      setError(err.message || 'Could not inspect target user batches.');
    }
  }, []);

  useEffect(() => {
    if (selectedUserUid) {
      void loadTargetUserBatches(selectedUserUid);
    }
  }, [selectedUserUid, loadTargetUserBatches]);

  const filteredDefinitions = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    return definitions.filter((d) => {
      if (catFilter !== 'ALL' && d.category !== catFilter) return false;
      if (!q) return true;
      return (
        d.name.toLowerCase().includes(q) ||
        d.description.toLowerCase().includes(q) ||
        d.requirementText.toLowerCase().includes(q)
      );
    });
  }, [definitions, catFilter, catalogSearch]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return allUsers.slice(0, 20);
    return allUsers
      .filter(
        (u) =>
          u.username.toLowerCase().includes(q) ||
          u.rivoId.toLowerCase().includes(q) ||
          u.email.toLowerCase().includes(q)
      )
      .slice(0, 20);
  }, [allUsers, userSearch]);

  const openCreateModal = () => {
    setFormName('');
    setFormCategory('SPECIAL');
    setFormRarity('EPIC');
    setFormDescription('');
    setFormRequirement('');
    setShowCreateModal(true);
  };

  const openEditModal = (def: BatchDefinitionRecord) => {
    setEditingDef(def);
    setFormName(def.name);
    setFormCategory(def.category);
    setFormRarity(def.rarity);
    setFormDescription(def.description);
    setFormRequirement(def.requirementText);
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest('/api/admin/batches/definitions', {
        method: 'POST',
        body: {
          name: formName,
          category: formCategory,
          rarity: formRarity,
          description: formDescription,
          requirementText: formRequirement,
        },
      });
      setShowCreateModal(false);
      setNotice(`Custom batch "${formName.trim()}" created and saved to database.`);
      await loadOverview();
    } catch (err: any) {
      setError(err.message || 'Could not create batch.');
    } finally {
      setBusy(false);
    }
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingDef) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/admin/batches/definitions/${encodeURIComponent(editingDef.id)}`, {
        method: 'PATCH',
        body: {
          name: formName,
          rarity: formRarity,
          description: formDescription,
          requirementText: formRequirement,
        },
      });
      setEditingDef(null);
      setNotice(`Updated batch "${formName.trim()}".`);
      await loadOverview();
    } catch (err: any) {
      setError(err.message || 'Could not update batch.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleEnabled = async (def: BatchDefinitionRecord) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/admin/batches/definitions/${encodeURIComponent(def.id)}`, {
        method: 'PATCH',
        body: { enabled: !def.enabled },
      });
      setNotice(`Batch "${def.name}" ${!def.enabled ? 'enabled' : 'disabled'}.`);
      await loadOverview();
    } catch (err: any) {
      setError(err.message || 'Could not change batch status.');
    } finally {
      setBusy(false);
    }
  };

  const handleAssignOrRevoke = async (batchId: string, action: 'GRANT' | 'REVOKE') => {
    if (!selectedUserUid) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ batches: ProfileBatchRecord[] }>('/api/admin/batches/manage', {
        method: 'POST',
        body: {
          targetUid: selectedUserUid,
          batchId,
          action,
          reason: assignReason.trim() || undefined,
        },
      });
      setTargetUserBatches(res.batches || []);
      setAssignReason('');
      setNotice(
        action === 'GRANT'
          ? 'Batch officially recorded as Admin-Awarded and synced to user profile.'
          : 'Admin-awarded batch revoked and synced to user profile.'
      );
      await loadOverview();
    } catch (err: any) {
      setError(err.message || 'Batch action failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveStaffPermissions = async (staffUid: string) => {
    const draft = permDrafts[staffUid];
    if (!draft) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/admin/batches/permissions/${encodeURIComponent(staffUid)}`, {
        method: 'PUT',
        body: draft,
      });
      setNotice('Staff Batch Management permissions updated and logged.');
      await loadOverview();
    } catch (err: any) {
      setError(err.message || 'Could not update staff permissions.');
    } finally {
      setBusy(false);
    }
  };

  const hasAnyWritePerm =
    myPermissions.canCreate ||
    myPermissions.canEdit ||
    myPermissions.canToggle ||
    myPermissions.canAssign;

  return (
    <div className="space-y-4">
      {/* Header & Permission Summary */}
      <div className="rounded-xl bg-[#111A28] border border-[#24364A] p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Award className="w-4 h-4 text-[#F5C451]" />
            <h2 className="font-display text-base font-bold text-white">
              Profile Batches Management
            </h2>
          </div>
          <p className="text-xs text-[#91A1B5] mt-0.5">
            {adminRole === 'SUPER_ADMIN'
              ? 'Super Admin: Full permission to create, edit, enable/disable, assign special batches, and delegate staff access.'
              : hasAnyWritePerm
                ? `Active delegated permissions: ${[
                    myPermissions.canCreate && 'Create',
                    myPermissions.canEdit && 'Edit',
                    myPermissions.canToggle && 'Enable/Disable',
                    myPermissions.canAssign && 'Assign/Revoke',
                  ]
                    .filter(Boolean)
                    .join(' · ')}`
                : 'Read-only view: No Batch Management write permissions have been granted by Super Admin.'}
          </p>
        </div>

        {myPermissions.canCreate && (
          <button
            type="button"
            onClick={openCreateModal}
            className="min-h-[40px] px-4 rounded-xl rivo-electric-gradient text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Create Custom Batch
          </button>
        )}
      </div>

      {error && (
        <div className="rounded-xl bg-rose-500/10 border border-rose-500/35 px-4 py-2.5 text-xs text-rose-200">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/35 px-4 py-2.5 text-xs text-emerald-200">
          {notice}
        </div>
      )}

      {/* Sub-Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
        {(
          [
            { id: 'CATALOG', label: `Catalog (${definitions.length})`, icon: Award, show: true },
            { id: 'ASSIGN', label: 'Assign / Revoke', icon: UserCheck, show: true },
            {
              id: 'PERMISSIONS',
              label: 'Staff Permissions',
              icon: Shield,
              show: myPermissions.canManagePermissions,
            },
            { id: 'AUDIT', label: `Audit Log (${auditLogs.length})`, icon: FileText, show: true },
          ] as const
        )
          .filter((item) => item.show)
          .map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer border ${
                  active
                    ? 'bg-[#087FFF] border-[#38B6FF] text-white'
                    : 'bg-[#111A28] border-[#24364A] text-[#91A1B5] hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {item.label}
              </button>
            );
          })}
      </div>

      {loading ? (
        <div className="rounded-xl bg-[#111A28] border border-[#24364A] p-8 text-center text-xs text-[#91A1B5]">
          Loading batch definitions &amp; permissions...
        </div>
      ) : tab === 'CATALOG' ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-[#91A1B5] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={catalogSearch}
                onChange={(e) => setCatalogSearch(e.target.value)}
                placeholder="Search batches by name or requirement..."
                className="w-full h-10 pl-9 pr-3 rounded-xl bg-[#111A28] border border-[#24364A] text-xs text-white placeholder-[#91A1B5]"
              />
            </div>
            <div className="flex items-center gap-1 overflow-x-auto">
              {(['ALL', 'ACHIEVEMENT', 'OFFICIAL_ROLE', 'VIP', 'SPECIAL'] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCatFilter(cat)}
                  className={`min-h-[36px] px-3 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer border ${
                    catFilter === cat
                      ? 'bg-[#087FFF]/20 border-[#38B6FF] text-white'
                      : 'bg-[#111A28] border-[#24364A] text-[#91A1B5]'
                  }`}
                >
                  {cat === 'ALL' ? 'All' : CATEGORY_LABELS[cat]}
                </button>
              ))}
            </div>
          </div>

          <div className="grid md:grid-cols-2 gap-3">
            {filteredDefinitions.map((def) => {
              const previewRecord: ProfileBatchRecord = {
                id: def.id,
                name: def.name,
                category: def.category,
                categoryLabel: CATEGORY_LABELS[def.category],
                description: def.description,
                requirementText: def.requirementText,
                earningDetails: def.requirementText,
                earned: true,
                earnedAt: null,
                progressCurrent: 1,
                progressTarget: 1,
                progressRemaining: 0,
                progressUnit: '',
                remainingText: '',
                artKey: def.artKey,
                imageUrl: def.imageUrl,
                rarity: def.rarity,
                enabled: def.enabled,
                isBuiltIn: def.isBuiltIn,
              };
              return (
                <div
                  key={def.id}
                  className={`rounded-xl bg-[#111A28] border p-4 flex flex-col justify-between gap-3 ${
                    def.enabled ? 'border-[#24364A]' : 'border-rose-500/40 opacity-75'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <div className="w-36 shrink-0">
                      <RectangularBatchPlaque batch={previewRecord} size="sm" />
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-bold text-white truncate">{def.name}</p>
                        <span
                          className={`text-[11px] font-semibold ${
                            def.enabled ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {def.enabled ? 'Enabled' : 'Disabled'}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#91A1B5]">
                        {CATEGORY_LABELS[def.category]} · {def.rarity} ·{' '}
                        {def.isBuiltIn ? 'Built-in' : 'Custom'}
                      </p>
                      <p className="text-xs text-[#C7D0DA] line-clamp-2">{def.requirementText}</p>
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#24364A]/70">
                    {myPermissions.canEdit && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => openEditModal(def)}
                        className="min-h-[34px] px-3 rounded-lg bg-[#070A10] border border-[#24364A] hover:border-[#38B6FF] text-xs text-[#C7D0DA] hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        Edit
                      </button>
                    )}
                    {myPermissions.canToggle && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleToggleEnabled(def)}
                        className={`min-h-[34px] px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                          def.enabled
                            ? 'bg-rose-500/10 border-rose-500/40 text-rose-200 hover:bg-rose-500/20'
                            : 'bg-emerald-500/10 border-emerald-500/40 text-emerald-200 hover:bg-emerald-500/20'
                        }`}
                      >
                        {def.enabled ? (
                          <>
                            <ToggleRight className="w-4 h-4" /> Disable
                          </>
                        ) : (
                          <>
                            <ToggleLeft className="w-4 h-4" /> Enable
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : tab === 'ASSIGN' ? (
        <div className="grid lg:grid-cols-12 gap-4">
          {/* User Picker */}
          <div className="lg:col-span-4 rounded-xl bg-[#111A28] border border-[#24364A] p-4 space-y-3">
            <h3 className="text-sm font-bold text-white">1. Select RIVO User</h3>
            <div className="relative">
              <Search className="w-4 h-4 text-[#91A1B5] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Search username, RIVO ID or email..."
                className="w-full h-10 pl-9 pr-3 rounded-xl bg-[#070A10] border border-[#24364A] text-xs text-white placeholder-[#91A1B5]"
              />
            </div>
            <div className="space-y-1.5 max-h-[360px] overflow-y-auto">
              {filteredUsers.map((u) => {
                const active = selectedUserUid === u.uid;
                return (
                  <button
                    key={u.uid}
                    type="button"
                    onClick={() => setSelectedUserUid(u.uid)}
                    className={`w-full text-left p-2.5 rounded-xl border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#087FFF]/20 border-[#38B6FF]'
                        : 'bg-[#070A10]/80 border-[#24364A] hover:border-[#38B6FF]/50'
                    }`}
                  >
                    <p className="text-xs font-semibold text-white truncate">{u.username}</p>
                    <p className="text-[11px] font-mono-num text-[#91A1B5] truncate">
                      {u.rivoId} · VIP {u.vipLevel}
                      {u.adminRole ? ` · ${u.adminRole}` : ''}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Target User Batch Assignment Panel */}
          <div className="lg:col-span-8 rounded-xl bg-[#111A28] border border-[#24364A] p-4 space-y-4">
            {!targetUserInfo ? (
              <div className="py-12 text-center text-xs text-[#91A1B5]">
                Select a user on the left to inspect earned batches and assign or revoke eligible Special/Custom batches.
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#24364A] pb-3">
                  <div>
                    <h3 className="text-sm font-bold text-white">
                      {targetUserInfo.username}{' '}
                      <span className="font-mono-num text-xs text-[#38B6FF] font-normal">
                        ({targetUserInfo.rivoId})
                      </span>
                    </h3>
                    <p className="text-xs text-[#91A1B5]">
                      VIP {targetUserInfo.vipLevel}
                      {targetUserInfo.adminRole ? ` · Role: ${targetUserInfo.adminRole}` : ' · Regular Member'}
                    </p>
                  </div>
                  <p className="text-xs font-mono-num text-emerald-400 font-semibold">
                    {targetUserBatches.filter((b) => b.earned).length} / {targetUserBatches.length} Earned
                  </p>
                </div>

                {myPermissions.canAssign ? (
                  <div className="space-y-2">
                    <label className="text-xs font-semibold text-[#C7D0DA] block">
                      Audit Reason / Note (Recorded in Audit Log &amp; Batch Details)
                    </label>
                    <input
                      type="text"
                      value={assignReason}
                      onChange={(e) => setAssignReason(e.target.value)}
                      placeholder="e.g. Official Winter Gala Tournament Champion"
                      maxLength={180}
                      className="w-full h-10 px-3 rounded-xl bg-[#070A10] border border-[#24364A] text-xs text-white placeholder-[#91A1B5]"
                    />
                  </div>
                ) : (
                  <div className="rounded-xl bg-amber-500/10 border border-amber-500/35 px-3.5 py-2.5 text-xs text-amber-200">
                    You do not have Batch Assignment permission. Ask Super Admin to authorize your account.
                  </div>
                )}

                <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
                  {targetUserBatches.map((batch) => {
                    const isProtectedSystem =
                      batch.category === 'OFFICIAL_ROLE' ||
                      batch.category === 'VIP' ||
                      (batch.category === 'ACHIEVEMENT' && batch.isBuiltIn !== false);
                    const isAdminAwarded = batch.awardSource === 'ADMIN_AWARDED';

                    return (
                      <div
                        key={batch.id}
                        className="rounded-xl bg-[#070A10]/85 border border-[#24364A] p-3 flex flex-wrap items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <div className="w-28 shrink-0">
                            <RectangularBatchPlaque batch={batch} size="sm" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-white truncate">{batch.name}</p>
                            <p className="text-[11px] text-[#91A1B5]">
                              {batch.categoryLabel} ·{' '}
                              {batch.earned
                                ? isAdminAwarded
                                  ? 'Earned (Admin-Awarded)'
                                  : 'Earned (System Verified)'
                                : 'Locked'}
                            </p>
                          </div>
                        </div>

                        <div className="shrink-0">
                          {isProtectedSystem ? (
                            <span className="inline-flex items-center gap-1 text-[11px] text-[#91A1B5]">
                              <Lock className="w-3 h-3" />
                              Auto-Verified Only
                            </span>
                          ) : myPermissions.canAssign ? (
                            batch.earned ? (
                              isAdminAwarded ? (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void handleAssignOrRevoke(batch.id, 'REVOKE')}
                                  className="min-h-[34px] px-3 rounded-lg bg-rose-500/15 border border-rose-500/40 text-xs font-semibold text-rose-200 hover:bg-rose-500/25 cursor-pointer"
                                >
                                  Revoke
                                </button>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-[11px] text-emerald-400 font-semibold">
                                  <CheckCircle2 className="w-3.5 h-3.5" /> Earned by Activity
                                </span>
                              )
                            ) : (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleAssignOrRevoke(batch.id, 'GRANT')}
                                className="min-h-[34px] px-3 rounded-lg rivo-electric-gradient text-xs font-semibold text-white cursor-pointer"
                              >
                                Assign Batch
                              </button>
                            )
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </div>
      ) : tab === 'PERMISSIONS' && myPermissions.canManagePermissions ? (
        <div className="rounded-xl bg-[#111A28] border border-[#24364A] p-4 space-y-4">
          <div>
            <h3 className="text-sm font-bold text-white">
              Super Admin — Delegated Batch Management Permissions
            </h3>
            <p className="text-xs text-[#91A1B5] mt-0.5">
              Admins and Moderators have zero Batch Management permissions by default. Explicitly check only the capabilities you authorize per staff member.
            </p>
          </div>

          {staffUsers.length === 0 ? (
            <p className="text-xs text-[#91A1B5] py-6 text-center">
              No secondary Admin or Moderator accounts exist yet. Assign staff roles in Admin Roles first.
            </p>
          ) : (
            <div className="space-y-3">
              {staffUsers.map((staff) => {
                const d = permDrafts[staff.uid] || {
                  canCreate: false,
                  canEdit: false,
                  canToggle: false,
                  canAssign: false,
                };
                return (
                  <div
                    key={staff.uid}
                    className="rounded-xl bg-[#070A10] border border-[#24364A] p-4 flex flex-wrap items-center justify-between gap-4"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-white">{staff.username}</p>
                      <p className="text-xs font-mono-num text-[#91A1B5]">
                        {staff.rivoId} · {staff.email} · Role:{' '}
                        <span className="text-[#38B6FF]">{staff.adminRole}</span>
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 text-xs">
                      {(
                        [
                          { key: 'canCreate', label: 'Create' },
                          { key: 'canEdit', label: 'Edit' },
                          { key: 'canToggle', label: 'Enable / Disable' },
                          { key: 'canAssign', label: 'Assign / Revoke' },
                        ] as const
                      ).map((perm) => (
                        <label
                          key={perm.key}
                          className="inline-flex items-center gap-1.5 text-[#C7D0DA] cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={d[perm.key]}
                            onChange={(e) =>
                              setPermDrafts((prev) => ({
                                ...prev,
                                [staff.uid]: {
                                  ...d,
                                  [perm.key]: e.target.checked,
                                },
                              }))
                            }
                            className="w-4 h-4 accent-[#087FFF] rounded"
                          />
                          <span>{perm.label}</span>
                        </label>
                      ))}

                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleSaveStaffPermissions(staff.uid)}
                        className="min-h-[36px] px-3.5 rounded-lg rivo-electric-gradient text-white text-xs font-semibold cursor-pointer"
                      >
                        Save
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* AUDIT LOG */
        <div className="rounded-xl bg-[#111A28] border border-[#24364A] p-4 space-y-3">
          <h3 className="text-sm font-bold text-white">Batch Management Audit Log</h3>
          {auditLogs.length === 0 ? (
            <p className="text-xs text-[#91A1B5] py-6 text-center">
              No manual batch assignments or definition edits recorded yet.
            </p>
          ) : (
            <div className="space-y-2 max-h-[460px] overflow-y-auto">
              {auditLogs.map((log) => (
                <div
                  key={log.id}
                  className="rounded-xl bg-[#070A10] border border-[#24364A] p-3 text-xs space-y-1"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono-num font-bold text-[#38B6FF]">{log.action}</span>
                    <span className="font-mono-num text-[11px] text-[#91A1B5]">
                      {new Date(log.createdAt).toLocaleString('en-IN')}
                    </span>
                  </div>
                  <p className="text-[#C7D0DA]">
                    By <span className="text-white font-semibold">{log.actorEmail}</span> (
                    {log.actorRole}) · Target: <span className="font-mono-num">{log.targetId}</span>
                  </p>
                  {log.details && (
                    <p className="text-[11px] text-[#91A1B5] font-mono-num break-all">
                      {JSON.stringify(log.details)}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Create / Edit Batch Modal */}
      {(showCreateModal || editingDef) && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => {
            setShowCreateModal(false);
            setEditingDef(null);
          }}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={editingDef ? handleEditSubmit : handleCreateSubmit}
            className="w-full max-w-md rounded-2xl bg-[#111A28] border border-[#24364A] p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-white">
                {editingDef ? `Edit Batch: ${editingDef.name}` : 'Create Custom Batch'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setShowCreateModal(false);
                  setEditingDef(null);
                }}
                aria-label="Close modal"
                className="w-8 h-8 rounded-lg bg-[#070A10] border border-[#24364A] flex items-center justify-center text-[#91A1B5] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-[#C7D0DA] font-semibold mb-1">Batch Name</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={48}
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="e.g. Festival Champion"
                  className="w-full h-10 px-3 rounded-xl bg-[#070A10] border border-[#24364A] text-white"
                />
              </div>

              {!editingDef && (
                <div>
                  <label className="block text-[#C7D0DA] font-semibold mb-1">Category</label>
                  <select
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value as ProfileBatchCategory)}
                    className="w-full h-10 px-3 rounded-xl bg-[#070A10] border border-[#24364A] text-white"
                  >
                    <option value="SPECIAL">Special Batch</option>
                    <option value="ACHIEVEMENT">Achievement Batch</option>
                  </select>
                </div>
              )}

              <div>
                <label className="block text-[#C7D0DA] font-semibold mb-1">Rarity</label>
                <select
                  value={formRarity}
                  onChange={(e) => setFormRarity(e.target.value as ProfileBatchRarity)}
                  disabled={editingDef?.category === 'OFFICIAL_ROLE'}
                  className="w-full h-10 px-3 rounded-xl bg-[#070A10] border border-[#24364A] text-white disabled:opacity-50"
                >
                  {editingDef?.category === 'OFFICIAL_ROLE' ? (
                    <option value="OFFICIAL">Official Verified</option>
                  ) : (
                    <>
                      <option value="RARE">Rare</option>
                      <option value="EPIC">Epic</option>
                      <option value="LEGENDARY">Legendary</option>
                      <option value="MYTHIC">Mythic</option>
                    </>
                  )}
                </select>
              </div>

              <div>
                <label className="block text-[#C7D0DA] font-semibold mb-1">
                  Exact Earning Requirement
                </label>
                <input
                  type="text"
                  required
                  maxLength={180}
                  value={formRequirement}
                  onChange={(e) => setFormRequirement(e.target.value)}
                  placeholder="e.g. Win the Official RIVO Summer Gala Tournament"
                  className="w-full h-10 px-3 rounded-xl bg-[#070A10] border border-[#24364A] text-white"
                />
              </div>

              <div>
                <label className="block text-[#C7D0DA] font-semibold mb-1">Description</label>
                <textarea
                  required
                  rows={3}
                  maxLength={260}
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  placeholder="Describe what this batch celebrates..."
                  className="w-full p-3 rounded-xl bg-[#070A10] border border-[#24364A] text-white resize-none"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowCreateModal(false);
                  setEditingDef(null);
                }}
                className="min-h-[40px] px-4 rounded-xl bg-[#070A10] border border-[#24364A] text-xs font-semibold text-[#C7D0DA] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="min-h-[40px] px-5 rounded-xl rivo-electric-gradient text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {busy ? 'Saving...' : editingDef ? 'Save Changes' : 'Create Batch'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
