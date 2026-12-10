import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  ChevronRight,
  History,
  Loader2,
  Search,
  ShieldCheck,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { PageHeader } from '../components/shared/PageHeader';
import type { AssignmentHistoryRecord, UserProfile } from '../types';
import { formatDate, formatDisplayName } from '../utils/finance';

export type SuperadminTab = 'clients' | 'admins';

export interface SuperadminClientsProps {
  profiles: UserProfile[];
  assignmentHistory: AssignmentHistoryRecord[];
  onAssignClient: (clientId: string, adminId: string) => Promise<void>;
  onSetUserRole: (userId: string, role: 'client' | 'admin') => Promise<void>;
}

export function SuperadminClients({
  profiles,
  assignmentHistory,
  onAssignClient,
  onSetUserRole,
}: SuperadminClientsProps) {
  const { t } = useTranslation();
  const [activeTab, setActiveTab] = useState<SuperadminTab>('clients');
  const [clientSearch, setClientSearch] = useState('');
  const [unassignedOnly, setUnassignedOnly] = useState(false);
  const [adminTabSearch, setAdminTabSearch] = useState('');
  const [selectedClientId, setSelectedClientId] = useState<string | null>(null);
  const [assigningClientId, setAssigningClientId] = useState<string | null>(null);
  const [updatingRoleUserId, setUpdatingRoleUserId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedClientId) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectedClientId(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedClientId]);

  const profileById = useMemo(() => {
    const map = new Map<string, UserProfile>();
    for (const p of profiles) {
      map.set(p.id, p);
    }
    return map;
  }, [profiles]);

  const admins = useMemo(() => {
    return profiles
      .filter((p) => p.role === 'admin')
      .sort((a, b) =>
        formatDisplayName(a.full_name, a.email).localeCompare(
          formatDisplayName(b.full_name, b.email),
        ),
      );
  }, [profiles]);

  const adminIds = useMemo(() => new Set(admins.map((a) => a.id)), [admins]);

  const clients = useMemo(() => {
    return profiles
      .filter((p) => p.role === 'client')
      .sort((a, b) =>
        formatDisplayName(a.full_name, a.email).localeCompare(
          formatDisplayName(b.full_name, b.email),
        ),
      );
  }, [profiles]);

  const clientCountByAdminId = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of clients) {
      if (c.assigned_admin_id && adminIds.has(c.assigned_admin_id)) {
        counts.set(c.assigned_admin_id, (counts.get(c.assigned_admin_id) ?? 0) + 1);
      }
    }
    return counts;
  }, [clients, adminIds]);

  const unassignedCount = useMemo(
    () => clients.filter((c) => !c.assigned_admin_id || !adminIds.has(c.assigned_admin_id)).length,
    [clients, adminIds],
  );

  const filteredClients = useMemo(() => {
    const q = clientSearch.trim().toLowerCase();
    return clients.filter((client) => {
      const assignedAdmin =
        client.assigned_admin_id && adminIds.has(client.assigned_admin_id)
          ? profileById.get(client.assigned_admin_id)
          : null;

      if (unassignedOnly && assignedAdmin) {
        return false;
      }

      if (!q) return true;

      const clientName = formatDisplayName(client.full_name, client.email).toLowerCase();
      const adminName = assignedAdmin
        ? formatDisplayName(assignedAdmin.full_name, assignedAdmin.email).toLowerCase()
        : 'unassigned';

      return (
        clientName.includes(q) ||
        client.email.toLowerCase().includes(q) ||
        client.province.toLowerCase().includes(q) ||
        adminName.includes(q)
      );
    });
  }, [clients, clientSearch, unassignedOnly, adminIds, profileById]);

  const filteredPromoteClients = useMemo(() => {
    const q = adminTabSearch.trim().toLowerCase();
    if (!q) return clients;
    return clients.filter((client) => {
      const clientName = formatDisplayName(client.full_name, client.email).toLowerCase();
      return (
        clientName.includes(q) ||
        client.email.toLowerCase().includes(q) ||
        client.province.toLowerCase().includes(q)
      );
    });
  }, [clients, adminTabSearch]);

  const selectedClient = useMemo(
    () => (selectedClientId ? profileById.get(selectedClientId) ?? null : null),
    [selectedClientId, profileById],
  );

  const selectedClientHistory = useMemo(() => {
    if (!selectedClientId) return [];
    return assignmentHistory
      .filter((entry) => entry.client_id === selectedClientId)
      .sort((a, b) => new Date(b.changed_at).getTime() - new Date(a.changed_at).getTime());
  }, [assignmentHistory, selectedClientId]);

  const resolveAdminLabel = (adminId: string | null): string => {
    if (!adminId) return t('superadmin.drawer.unassigned');
    const match = profileById.get(adminId);
    if (!match) return t('superadmin.drawer.unknownAdmin');
    return formatDisplayName(match.full_name, match.email);
  };

  const resolveActorLabel = (actorId: string): string => {
    const match = profileById.get(actorId);
    if (!match) return t('superadmin.drawer.superadminActor');
    return formatDisplayName(match.full_name, match.email);
  };

  const handleAssignChange = async (client: UserProfile, nextAdminId: string) => {
    if (!nextAdminId || nextAdminId === client.assigned_admin_id) return;
    setErrorMessage(null);
    setAssigningClientId(client.id);
    try {
      await onAssignClient(client.id, nextAdminId);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : t('superadmin.error.assignFailed'));
    } finally {
      setAssigningClientId(null);
    }
  };

  const handleRoleChange = async (user: UserProfile, nextRole: 'client' | 'admin') => {
    setErrorMessage(null);
    setUpdatingRoleUserId(user.id);
    try {
      await onSetUserRole(user.id, nextRole);
      if (selectedClientId === user.id && nextRole === 'admin') {
        setSelectedClientId(null);
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : t('superadmin.error.roleFailed'));
    } finally {
      setUpdatingRoleUserId(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader title={t('superadmin.title')} />

      {/* Inline Error Banner */}
      {errorMessage && (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 rounded-2xl border border-[#F1CFC7] bg-[#FDF3F0] px-4 py-3 text-sm text-[#9B3B26] dark:border-[#5D2A20] dark:bg-[#2A1713] dark:text-[#F4A28C]"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMessage(null)}
            aria-label={t('superadmin.error.dismissAria')}
            className="rounded-lg p-1 opacity-80 hover:opacity-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Two-Tab Switcher: Clients & Admins */}
      <div
        role="tablist"
        aria-label={t('superadmin.tabs.ariaLabel')}
        className="inline-flex items-center gap-1 rounded-xl border border-[#E5E1D8] bg-white p-1 dark:border-[#223A34] dark:bg-[#132420]"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'clients'}
          onClick={() => setActiveTab('clients')}
          className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
            activeTab === 'clients'
              ? 'bg-[#173D35] text-white dark:bg-[#D9B66F] dark:text-[#122621]'
              : 'text-[#56615C] hover:text-[#1E2421] dark:text-[#A5B9A5] dark:hover:text-[#F4F2EC]'
          }`}
        >
          <Users className="h-3.5 w-3.5" />
          <span>{t('superadmin.tabs.clients')}</span>
          <span className="tabular-nums text-[11px] tabular-nums opacity-80">({clients.length})</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'admins'}
          onClick={() => setActiveTab('admins')}
          className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
            activeTab === 'admins'
              ? 'bg-[#173D35] text-white dark:bg-[#D9B66F] dark:text-[#122621]'
              : 'text-[#56615C] hover:text-[#1E2421] dark:text-[#A5B9A5] dark:hover:text-[#F4F2EC]'
          }`}
        >
          <ShieldCheck className="h-3.5 w-3.5" />
          <span>{t('superadmin.tabs.admins')}</span>
          <span className="tabular-nums text-[11px] tabular-nums opacity-80">({admins.length})</span>
        </button>
      </div>

      {activeTab === 'clients' ? (
        <section className="rounded-3xl border border-[#E5E1D8] bg-white shadow-xs dark:border-[#223A34] dark:bg-[#132420]">
          {/* Search & Unassigned Filter Bar */}
          <div className="flex flex-col gap-3 border-b border-[#EFECE3] p-4 sm:flex-row sm:items-center sm:justify-between sm:px-6 dark:border-[#1E352F]">
            <div className="relative w-full sm:max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#73827B] dark:text-[#86A092]" />
              <input
                type="text"
                value={clientSearch}
                onChange={(e) => setClientSearch(e.target.value)}
                placeholder={t('superadmin.clientsTab.searchPlaceholder')}
                aria-label={t('superadmin.clientsTab.searchAria')}
                className="w-full rounded-xl border border-[#DDD8CE] bg-[#FAF8F4] py-2 pl-9 pr-8 text-sm text-[#1E2421] placeholder:text-[#73827B] focus:border-[#173D35] focus:bg-white focus:outline-none dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white dark:placeholder:text-[#7D9489] dark:focus:border-[#D9B66F]"
              />
              {clientSearch && (
                <button
                  type="button"
                  onClick={() => setClientSearch('')}
                  aria-label={t('superadmin.clientsTab.clearSearchAria')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-[#73827B] hover:text-[#1E2421] dark:text-[#86A092] dark:hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <label className="inline-flex cursor-pointer items-center gap-2.5 self-start rounded-xl border border-[#E5E1D8] bg-[#FAF8F4] px-3.5 py-2 text-xs font-medium text-[#3C4641] select-none transition-colors hover:border-[#173D35]/40 sm:self-auto dark:border-[#223A34] dark:bg-[#0E1C18] dark:text-[#C5D2CB] dark:hover:border-[#D9B66F]/50">
              <input
                type="checkbox"
                checked={unassignedOnly}
                onChange={(e) => setUnassignedOnly(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-[#C7C1B5] accent-[#173D35] dark:accent-[#D9B66F]"
              />
              <span>{t('superadmin.clientsTab.unassignedOnly')}</span>
              <span className="tabular-nums text-[11px] tabular-nums text-[#6B7671] dark:text-[#86A092]">
                ({unassignedCount})
              </span>
            </label>
          </div>

          {/* Clients Table */}
          {filteredClients.length === 0 ? (
            <div className="px-6 py-14 text-center">
              <p className="text-sm font-medium text-[#1E2421] dark:text-[#F4F2EC]">
                {clients.length === 0
                  ? t('superadmin.clientsTab.emptyNoClients')
                  : t('superadmin.clientsTab.emptyNoFilterMatch')}
              </p>
              {(clientSearch || unassignedOnly) && (
                <button
                  type="button"
                  onClick={() => {
                    setClientSearch('');
                    setUnassignedOnly(false);
                  }}
                  className="mt-3 text-xs font-medium text-[#173D35] underline underline-offset-4 hover:text-[#1F5146] dark:text-[#D9B66F]"
                >
                  {t('superadmin.clientsTab.resetFilters')}
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[#EFECE3] text-xs font-semibold text-[#56615C] dark:border-[#1E352F] dark:text-[#A5B9A5]">
                    <th className="px-6 py-3.5">{t('superadmin.clientsTab.colName')}</th>
                    <th className="px-4 py-3.5">{t('superadmin.clientsTab.colEmail')}</th>
                    <th className="px-4 py-3.5">{t('superadmin.clientsTab.colProvince')}</th>
                    <th className="px-4 py-3.5">{t('superadmin.clientsTab.colAssignedAdmin')}</th>
                    <th className="px-6 py-3.5 text-right">{t('superadmin.clientsTab.colJoined')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F2EFE8] dark:divide-[#1B312B]">
                  {filteredClients.map((client) => {
                    const hasValidAdmin =
                      Boolean(client.assigned_admin_id) &&
                      adminIds.has(client.assigned_admin_id as string);
                    const selectValue = hasValidAdmin ? (client.assigned_admin_id as string) : '';
                    const isSaving = assigningClientId === client.id;
                    const isSelected = selectedClientId === client.id;

                    return (
                      <tr
                        key={client.id}
                        tabIndex={0}
                        onClick={() => setSelectedClientId(client.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setSelectedClientId(client.id);
                          }
                        }}
                        className={`cursor-pointer transition-colors focus:outline-none focus-visible:bg-[#F4F8F4] dark:focus-visible:bg-[#192F2A] ${
                          isSelected
                            ? 'bg-[#F4F8F4] dark:bg-[#192F2A]'
                            : 'hover:bg-[#FAF8F4] dark:hover:bg-[#172C27]'
                        }`}
                      >
                        <td className="px-6 py-3.5 font-medium text-[#1E2421] dark:text-[#F4F2EC]">
                          <div className="flex items-center gap-2">
                            <span>{formatDisplayName(client.full_name, client.email)}</span>
                            <ChevronRight className="h-3.5 w-3.5 text-[#9AA9A2] opacity-70" />
                          </div>
                        </td>
                        <td className="px-4 py-3.5 tabular-nums text-xs text-[#56615C] dark:text-[#B3C1BA]">
                          {client.email}
                        </td>
                        <td className="px-4 py-3.5 text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                          {client.province}
                        </td>
                        <td
                          className="px-4 py-3.5"
                          onClick={(e) => e.stopPropagation()}
                          onKeyDown={(e) => e.stopPropagation()}
                        >
                          <div className="flex items-center gap-2">
                            <select
                              aria-label={t('superadmin.clientsTab.assignedAdminAria', {
                                name: formatDisplayName(client.full_name, client.email),
                              })}
                              value={selectValue}
                              disabled={isSaving || admins.length === 0}
                              title={
                                admins.length === 0
                                  ? t('superadmin.clientsTab.noAdminsTooltip')
                                  : undefined
                              }
                              onChange={(e) => void handleAssignChange(client, e.target.value)}
                              className={`w-52 rounded-xl border bg-white px-3 py-1.5 text-xs font-medium transition-colors focus:border-[#173D35] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:bg-[#0E1C18] dark:focus:border-[#D9B66F] ${
                                !hasValidAdmin
                                  ? 'border-[#E6C9A2] text-[#8B621D] dark:border-[#6A5126] dark:text-[#E7C684]'
                                  : 'border-[#DDD8CE] text-[#1E2421] dark:border-[#29443C] dark:text-[#F4F2EC]'
                              }`}
                            >
                              {!hasValidAdmin && (
                                <option value="" disabled>
                                  {t('superadmin.clientsTab.unassignedOption')}
                                </option>
                              )}
                              {admins.map((admin) => (
                                <option key={admin.id} value={admin.id}>
                                  {formatDisplayName(admin.full_name, admin.email)}
                                </option>
                              ))}
                            </select>
                            {isSaving && (
                              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#173D35] dark:text-[#D9B66F]" />
                            )}
                          </div>
                        </td>
                        <td className="px-6 py-3.5 text-right text-xs text-[#56615C] whitespace-nowrap dark:text-[#A5B9A5]">
                          {formatDate(client.created_at)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : (
        <div className="space-y-6">
          {/* Current Admins Table */}
          <section className="rounded-3xl border border-[#E5E1D8] bg-white shadow-xs dark:border-[#223A34] dark:bg-[#132420]">
            <div className="border-b border-[#EFECE3] px-6 py-4 dark:border-[#1E352F]">
              <h2 className="font-display text-base font-semibold text-[#173D35] dark:text-[#F4F2EC]">
                {t('superadmin.adminsTab.currentAdminsTitle', { count: admins.length })}
              </h2>
            </div>

            {admins.length === 0 ? (
              <p className="px-6 py-10 text-center text-sm text-[#56615C] dark:text-[#A5B9A5]">
                {t('superadmin.adminsTab.emptyCurrentAdmins')}
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-[#EFECE3] text-xs font-semibold text-[#56615C] dark:border-[#1E352F] dark:text-[#A5B9A5]">
                      <th className="px-6 py-3.5">{t('superadmin.adminsTab.colName')}</th>
                      <th className="px-4 py-3.5">{t('superadmin.adminsTab.colEmail')}</th>
                      <th className="px-4 py-3.5">{t('superadmin.adminsTab.colProvince')}</th>
                      <th className="px-4 py-3.5 text-right">{t('superadmin.adminsTab.colClients')}</th>
                      <th className="px-4 py-3.5">{t('superadmin.adminsTab.colJoined')}</th>
                      <th className="px-6 py-3.5 text-right">{t('superadmin.adminsTab.colAction')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F2EFE8] dark:divide-[#1B312B]">
                    {admins.map((admin) => {
                      const assignedCount = clientCountByAdminId.get(admin.id) ?? 0;
                      const isUpdating = updatingRoleUserId === admin.id;

                      return (
                        <tr key={admin.id}>
                          <td className="px-6 py-3.5 font-medium text-[#1E2421] dark:text-[#F4F2EC]">
                            {formatDisplayName(admin.full_name, admin.email)}
                          </td>
                          <td className="px-4 py-3.5 tabular-nums text-xs text-[#56615C] dark:text-[#B3C1BA]">
                            {admin.email}
                          </td>
                          <td className="px-4 py-3.5 text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                            {admin.province}
                          </td>
                          <td className="px-4 py-3.5 text-right tabular-nums text-xs font-semibold tabular-nums text-[#173D35] dark:text-[#D9B66F]">
                            {assignedCount}
                          </td>
                          <td className="px-4 py-3.5 text-xs text-[#56615C] whitespace-nowrap dark:text-[#A5B9A5]">
                            {formatDate(admin.created_at)}
                          </td>
                          <td className="px-6 py-3.5 text-right">
                            <button
                              type="button"
                              disabled={isUpdating}
                              onClick={() => void handleRoleChange(admin, 'client')}
                              className="inline-flex items-center gap-1.5 rounded-xl border border-[#DDD8CE] bg-white px-3 py-1.5 text-xs font-medium text-[#3C4641] transition-colors hover:border-[#C95A49]/50 hover:bg-[#FDF3F0] hover:text-[#9B3B26] disabled:opacity-60 dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-[#C5D2CB] dark:hover:border-[#7B3B2E] dark:hover:bg-[#2A1713] dark:hover:text-[#F4A28C] whitespace-nowrap"
                            >
                              {isUpdating ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <UserMinus className="h-3.5 w-3.5" />
                              )}
                              <span>{t('superadmin.adminsTab.revertToClient')}</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Promote Clients to Admin */}
          <section className="rounded-3xl border border-[#E5E1D8] bg-white shadow-xs dark:border-[#223A34] dark:bg-[#132420]">
            <div className="flex flex-col gap-3 border-b border-[#EFECE3] p-4 sm:flex-row sm:items-center sm:justify-between sm:px-6 dark:border-[#1E352F]">
              <h2 className="font-display text-base font-semibold text-[#173D35] dark:text-[#F4F2EC]">
                {t('superadmin.adminsTab.promoteTitle')}
              </h2>

              <div className="relative w-full sm:max-w-xs">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#73827B] dark:text-[#86A092]" />
                <input
                  type="text"
                  value={adminTabSearch}
                  onChange={(e) => setAdminTabSearch(e.target.value)}
                  placeholder={t('superadmin.adminsTab.promoteSearchPlaceholder')}
                  aria-label={t('superadmin.adminsTab.promoteSearchAria')}
                  className="w-full rounded-xl border border-[#DDD8CE] bg-[#FAF8F4] py-1.5 pl-9 pr-8 text-xs text-[#1E2421] placeholder:text-[#73827B] focus:border-[#173D35] focus:bg-white focus:outline-none dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white dark:placeholder:text-[#7D9489] dark:focus:border-[#D9B66F]"
                />
                {adminTabSearch && (
                  <button
                    type="button"
                    onClick={() => setAdminTabSearch('')}
                    aria-label={t('superadmin.clientsTab.clearSearchAria')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-[#73827B] hover:text-[#1E2421] dark:text-[#86A092] dark:hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            {filteredPromoteClients.length === 0 ? (
              <p className="px-6 py-10 text-center text-sm text-[#56615C] dark:text-[#A5B9A5]">
                {clients.length === 0
                  ? t('superadmin.adminsTab.emptyNoClientsAvailable')
                  : t('superadmin.adminsTab.emptyNoSearchMatch')}
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-[#EFECE3] text-xs font-semibold text-[#56615C] dark:border-[#1E352F] dark:text-[#A5B9A5]">
                      <th className="px-6 py-3.5">{t('superadmin.adminsTab.colName')}</th>
                      <th className="px-4 py-3.5">{t('superadmin.adminsTab.colEmail')}</th>
                      <th className="px-4 py-3.5">{t('superadmin.adminsTab.colProvince')}</th>
                      <th className="px-4 py-3.5">{t('superadmin.adminsTab.colJoined')}</th>
                      <th className="px-6 py-3.5 text-right">{t('superadmin.adminsTab.colAction')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F2EFE8] dark:divide-[#1B312B]">
                    {filteredPromoteClients.map((client) => {
                      const isUpdating = updatingRoleUserId === client.id;

                      return (
                        <tr key={client.id}>
                          <td className="px-6 py-3.5 font-medium text-[#1E2421] dark:text-[#F4F2EC]">
                            {formatDisplayName(client.full_name, client.email)}
                          </td>
                          <td className="px-4 py-3.5 tabular-nums text-xs text-[#56615C] dark:text-[#B3C1BA]">
                            {client.email}
                          </td>
                          <td className="px-4 py-3.5 text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                            {client.province}
                          </td>
                          <td className="px-4 py-3.5 text-xs text-[#56615C] whitespace-nowrap dark:text-[#A5B9A5]">
                            {formatDate(client.created_at)}
                          </td>
                          <td className="px-6 py-3.5 text-right">
                            <button
                              type="button"
                              disabled={isUpdating}
                              onClick={() => void handleRoleChange(client, 'admin')}
                              className="inline-flex items-center gap-1.5 rounded-xl bg-[#173D35] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#1F5146] disabled:opacity-60 dark:bg-[#2A6B5C] dark:hover:bg-[#34806E] whitespace-nowrap"
                            >
                              {isUpdating ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <UserPlus className="h-3.5 w-3.5" />
                              )}
                              <span>{t('superadmin.adminsTab.makeAdmin')}</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* Client Assignment History Slide-Over Side Panel */}
      {selectedClient && (
        <div
          className="fixed inset-0 z-50 flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-label={t('superadmin.drawer.dialogAria', {
            name: formatDisplayName(selectedClient.full_name, selectedClient.email),
          })}
        >
          <div
            className="fixed inset-0 bg-[#0A1613]/45 backdrop-blur-[1px]"
            onClick={() => setSelectedClientId(null)}
          />
          <aside className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-[#E5E1D8] bg-white shadow-2xl dark:border-[#223A34] dark:bg-[#132420]">
            {/* Drawer Header */}
            <div className="flex items-start justify-between gap-3 border-b border-[#EFECE3] px-6 py-5 dark:border-[#1E352F]">
              <div className="min-w-0">
                <h2 className="truncate font-display text-lg font-semibold text-[#173D35] dark:text-[#F4F2EC]">
                  {formatDisplayName(selectedClient.full_name, selectedClient.email)}
                </h2>
                <p className="mt-0.5 truncate tabular-nums text-xs text-[#56615C] dark:text-[#A5B9A5]">
                  {selectedClient.email}
                </p>
                <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#56615C] dark:text-[#B3C1BA]">
                  <span>{t('superadmin.drawer.provinceLabel', { province: selectedClient.province })}</span>
                  <span aria-hidden="true">·</span>
                  <span>{t('superadmin.drawer.joinedLabel', { date: formatDate(selectedClient.created_at) })}</span>
                </div>
                <div className="mt-2 text-xs text-[#56615C] dark:text-[#B3C1BA]">
                  {t('superadmin.drawer.currentAdminLabel')}
                  <span className="font-medium text-[#1E2421] dark:text-[#F4F2EC]">
                    {selectedClient.assigned_admin_id && adminIds.has(selectedClient.assigned_admin_id)
                      ? resolveAdminLabel(selectedClient.assigned_admin_id)
                      : t('superadmin.drawer.unassigned')}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setSelectedClientId(null)}
                aria-label={t('superadmin.drawer.closeAria')}
                className="rounded-lg p-1.5 text-[#56615C] transition-colors hover:bg-[#F7F5EF] hover:text-[#173D35] dark:text-[#A5B9A5] dark:hover:bg-[#192F2A] dark:hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Assignment History Feed */}
            <div className="flex-1 overflow-y-auto px-6 py-5">
              <div className="mb-4 flex items-center gap-2">
                <History className="h-4 w-4 text-[#173D35] dark:text-[#D9B66F]" />
                <h3 className="font-display text-sm font-semibold text-[#173D35] dark:text-[#F4F2EC]">
                  {t('superadmin.drawer.historyTitle', { count: selectedClientHistory.length })}
                </h3>
              </div>

              {selectedClientHistory.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[#DDD8CE] bg-[#FAF8F4] px-4 py-8 text-center text-xs text-[#56615C] dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-[#A5B9A5]">
                  {t('superadmin.drawer.emptyHistory')}
                </div>
              ) : (
                <ol className="space-y-3">
                  {selectedClientHistory.map((entry) => (
                    <li
                      key={entry.id}
                      className="rounded-2xl border border-[#EFECE3] bg-[#FAF8F4] p-4 dark:border-[#1E352F] dark:bg-[#0E1C18]"
                    >
                      <div className="flex flex-wrap items-center gap-1.5 text-sm font-medium text-[#1E2421] dark:text-[#F4F2EC]">
                        <span
                          className={
                            entry.old_admin_id
                              ? ''
                              : 'text-[#6B7671] italic dark:text-[#9AA9A2]'
                          }
                        >
                          {resolveAdminLabel(entry.old_admin_id)}
                        </span>
                        <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[#73827B] dark:text-[#D9B66F]" />
                        <span
                          className={
                            entry.new_admin_id
                              ? 'text-[#173D35] dark:text-[#D9B66F]'
                              : 'text-[#6B7671] italic dark:text-[#9AA9A2]'
                          }
                        >
                          {resolveAdminLabel(entry.new_admin_id)}
                        </span>
                      </div>

                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[#56615C] dark:text-[#A5B9A5]">
                        <span>{t('superadmin.drawer.changedBy', { actor: resolveActorLabel(entry.changed_by) })}</span>
                        <span className="whitespace-nowrap">{formatDate(entry.changed_at)}</span>
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}

export default SuperadminClients;
