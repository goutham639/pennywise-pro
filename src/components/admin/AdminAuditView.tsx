import React, { useMemo, useState } from 'react';
import { Shield } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { auditActionLabel } from '../../utils/auditActionLabel';
import type { AuditLog, UserProfile } from '../../types';
import { formatDate } from '../../utils/finance';
import { PageHeader } from '../shared/PageHeader';
import { PageActionsSlot } from '../layout/TopBarContext';
import { EmptyState } from '../shared/UiPrimitives';

interface AdminAuditViewProps {
  auditLogs: AuditLog[];
  assignedClients: UserProfile[];
}

export function AdminAuditView({ auditLogs, assignedClients }: AdminAuditViewProps) {
  const { t } = useTranslation();
  const [clientFilter, setClientFilter] = useState('all');

  const clientMap = useMemo(
    () => new Map(assignedClients.map((c) => [c.id, c.full_name])),
    [assignedClients],
  );

  const filteredLogs = useMemo(() => {
    if (clientFilter === 'all') return auditLogs;
    return auditLogs.filter((l) => l.target_client_id === clientFilter);
  }, [auditLogs, clientFilter]);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-end">
        <PageActionsSlot />
      </div>
      <PageHeader
        title={t('admin.audit.title')}
        actions={
          <select
            aria-label={t('admin.audit.filterAria')}
            value={clientFilter}
            onChange={(e) => setClientFilter(e.target.value)}
            className="rounded-xl border border-[#D8D3C6] bg-white px-3 py-2 text-xs font-medium text-[#1E2421] outline-none focus:border-[#173D35] dark:border-[#2B473F] dark:bg-[#132420] dark:text-[#F4F2EC]"
          >
            <option value="all">{t('admin.audit.allClients')}</option>
            {assignedClients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.full_name}
              </option>
            ))}
          </select>
        }
      />

      <div className="rounded-2xl border border-[#E5E1D8] bg-white shadow-[0_1px_2px_rgba(23,61,53,0.04)] dark:border-[#223A34] dark:bg-[#132420]">
        {filteredLogs.length === 0 ? (
          <div className="p-6">
            <EmptyState
              pennyMood="helpful"
              title={t('admin.audit.emptyTitle')}
              description={t('admin.audit.emptyDesc')}
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#E5E1D8] text-xs font-medium text-[#56615C] dark:border-[#223A34] dark:text-[#A5B9A5]">
                  <th className="px-6 py-3">{t('admin.audit.colTimestamp')}</th>
                  <th className="px-4 py-3">{t('admin.audit.colActor')}</th>
                  <th className="px-4 py-3">{t('admin.audit.colClientScope')}</th>
                  <th className="px-4 py-3">{t('admin.audit.colAction')}</th>
                  <th className="px-6 py-3">{t('admin.audit.colDetails')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFECE4] dark:divide-[#1E332D]">
                {filteredLogs.map((log) => (
                  <tr key={log.id} className="transition-colors hover:bg-[#FAF8F4] dark:hover:bg-[#192F2A]/50">
                    <td className="px-6 py-3 tabular-nums text-xs text-[#56615C] tabular-nums dark:text-[#A5B9A5] whitespace-nowrap">
                      {formatDate(log.created_at)}
                    </td>
                    <td className="px-4 py-3 text-xs font-medium text-[#1E2421] dark:text-[#F4F2EC] whitespace-nowrap">
                      {log.actor_name || t('admin.audit.fallbackActor')}
                    </td>
                    <td className="px-4 py-3 text-xs text-[#56615C] dark:text-[#D5DDD5] whitespace-nowrap">
                      {log.target_client_id ? clientMap.get(log.target_client_id) ?? t('admin.audit.fallbackClient') : t('admin.audit.systemScope')}
                    </td>
                    <td className="px-4 py-3">
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1E2421] dark:text-[#F4F2EC] whitespace-nowrap">
                        <Shield className="h-3.5 w-3.5 text-[#173D35] dark:text-[#D9B66F]" />
                        {auditActionLabel(log.action, t)}
                      </span>
                    </td>
                    <td className="px-6 py-3 tabular-nums text-[11px] text-[#56615C] dark:text-[#A5B9A5]">
                      {Object.entries(log.metadata ?? {})
                        .map(([k, v]) => `${k}: ${String(v)}`)
                        .join(' · ') || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
