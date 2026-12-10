import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Mail, Send } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { FinancialDocument, Transaction, UserProfile } from '../../types';
import { calculateFinancialSummary, formatDate, formatMoney, translateCategory } from '../../utils/finance';
import { PageHeader } from '../shared/PageHeader';
import { EmptyState, StatusLabel } from '../shared/UiPrimitives';

interface AdminClientsViewProps {
  assignedClients: UserProfile[];
  selectedClientId: string | null;
  onSelectClient: (clientId: string) => void;
  transactions: Transaction[];
  documents: FinancialDocument[];
  initialTxStatusFilter?: 'all' | 'recorded' | 'verified';
  filterResetKey?: number;
  onVerifyTransaction: (txId: string) => Promise<void>;
  onRequestMissingDocument: (payload: {
    client: UserProfile;
    documentName: string;
    instructions: string;
  }) => Promise<void>;
}

export function AdminClientsView({
  assignedClients,
  selectedClientId,
  onSelectClient,
  transactions,
  documents,
  initialTxStatusFilter,
  filterResetKey,
  onVerifyTransaction,
  onRequestMissingDocument,
}: AdminClientsViewProps) {
  const { t } = useTranslation();

  const activeClient = useMemo(
    () => assignedClients.find((c) => c.id === selectedClientId) ?? assignedClients[0] ?? null,
    [assignedClients, selectedClientId],
  );

  const [txStatusFilter, setTxStatusFilter] = useState<'all' | 'recorded' | 'verified'>(
    initialTxStatusFilter ?? 'all',
  );
  const [docRequestName, setDocRequestName] = useState('');
  const [docRequestNotes, setDocRequestNotes] = useState('');
  const [sendingRequest, setSendingRequest] = useState(false);

  useEffect(() => {
    setTxStatusFilter(initialTxStatusFilter ?? 'all');
  }, [initialTxStatusFilter, filterResetKey]);

  const unverifiedCountByClient = useMemo(() => {
    const counts = new Map<string, number>();
    for (const tx of transactions) {
      if (tx.status === 'recorded') {
        counts.set(tx.client_id, (counts.get(tx.client_id) ?? 0) + 1);
      }
    }
    return counts;
  }, [transactions]);

  const clientTx = useMemo(
    () =>
      activeClient
        ? transactions
            .filter((t) => t.client_id === activeClient.id)
            // Newest first (ISO dates sort lexically).
            .sort((a, b) => b.transaction_date.localeCompare(a.transaction_date))
        : [],
    [transactions, activeClient],
  );
  const filteredClientTx = useMemo(() => {
    if (txStatusFilter === 'all') return clientTx;
    return clientTx.filter((t) => t.status === txStatusFilter);
  }, [clientTx, txStatusFilter]);
  const clientUnverifiedCount = useMemo(
    () => clientTx.filter((t) => t.status === 'recorded').length,
    [clientTx],
  );
  const clientVerifiedCount = clientTx.length - clientUnverifiedCount;

  const clientDocs = useMemo(
    () => (activeClient ? documents.filter((d) => d.client_id === activeClient.id) : []),
    [documents, activeClient],
  );
  const summary = useMemo(() => calculateFinancialSummary(clientTx), [clientTx]);

  const handleRequestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeClient || !docRequestName.trim()) return;
    setSendingRequest(true);
    try {
      await onRequestMissingDocument({
        client: activeClient,
        documentName: docRequestName.trim(),
        instructions: docRequestNotes.trim(),
      });
      setDocRequestName('');
      setDocRequestNotes('');
    } finally {
      setSendingRequest(false);
    }
  };

  if (assignedClients.length === 0) {
    return (
      <EmptyState
        pennyMood="helpful"
        title={t('admin.clients.emptyRosterTitle')}
        description={t('admin.clients.emptyRosterDesc')}
      />
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader title={t('admin.clients.title')} />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Client Directory Rail */}
        <aside className="rounded-2xl border border-[#E5E1D8] bg-white shadow-[0_1px_2px_rgba(23,61,53,0.04)] xl:col-span-4 dark:border-[#223A34] dark:bg-[#132420]">
          <div className="border-b border-[#E5E1D8] px-5 py-4 dark:border-[#223A34]">
            <h2 className="font-display text-sm font-semibold text-[#1E2421] dark:text-[#F4F2EC]">
              {t('admin.clients.rosterTitle', { count: assignedClients.length })}
            </h2>
          </div>
          <ul className="divide-y divide-[#EFECE4] dark:divide-[#1E332D]">
            {assignedClients.map((client) => {
              const isSelected = activeClient?.id === client.id;
              const unverified = unverifiedCountByClient.get(client.id) ?? 0;
              return (
                <li key={client.id}>
                  <button
                    type="button"
                    onClick={() => onSelectClient(client.id)}
                    className={`w-full px-5 py-4 text-left transition-colors ${
                      isSelected
                        ? 'bg-[#F7F5EF] dark:bg-[#192F2A]'
                        : 'hover:bg-[#FAF8F4] dark:hover:bg-[#192F2A]/50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-sm font-semibold text-[#1E2421] dark:text-[#F4F2EC]">
                        {client.full_name}
                      </p>
                      {unverified > 0 && (
                        <span className="tabular-nums text-[11px] font-semibold text-[#B85742] tabular-nums dark:text-[#F4A28C] whitespace-nowrap">
                          {t('admin.clients.unverifiedCount', { count: unverified })}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-[#56615C] dark:text-[#A5B9A5]">
                      {t('admin.clients.taxYearSub', {
                        province: client.province,
                        year: client.preferred_tax_year,
                      })}
                    </p>
                    <p className="mt-0.5 truncate tabular-nums text-[11px] text-[#56615C] dark:text-[#A5B9A5]">
                      {client.email}
                    </p>
                  </button>
                </li>
              );
            })}
          </ul>
        </aside>

        {/* Active Client File Workspace */}
        {activeClient && (
          <div className="space-y-6 xl:col-span-8">
            {/* Profile & Financial Snapshot */}
            <div className="rounded-2xl border border-[#E5E1D8] bg-white p-6 shadow-[0_1px_2px_rgba(23,61,53,0.04)] dark:border-[#223A34] dark:bg-[#132420]">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E5E1D8] pb-4 dark:border-[#223A34]">
                <div>
                  <h2 className="font-display text-lg font-semibold text-[#1E2421] dark:text-[#F4F2EC]">
                    {activeClient.full_name}
                  </h2>
                  <p className="mt-0.5 text-xs text-[#56615C] dark:text-[#A5B9A5]">
                    {activeClient.email} · {activeClient.phone || t('admin.clients.noPhone')} · {t('admin.clients.provinceLabel', { province: activeClient.province })}
                  </p>
                </div>
                <span className="tabular-nums text-xs text-[#56615C] dark:text-[#A5B9A5]">
                  {t('admin.clients.taxYearLabel', { year: activeClient.preferred_tax_year })}
                </span>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <p className="text-xs text-[#56615C] dark:text-[#A5B9A5]">
                    {t('admin.clients.summary.totalIncome')}
                  </p>
                  <p className="mt-1 tabular-nums text-lg font-semibold text-[#173D35] tabular-nums dark:text-[#A5B9A5]">
                    {formatMoney(summary.totalIncome)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[#56615C] dark:text-[#A5B9A5]">
                    {t('admin.clients.summary.totalExpenses')}
                  </p>
                  <p className="mt-1 tabular-nums text-lg font-semibold text-[#C85B43] tabular-nums dark:text-[#F4A28C]">
                    {formatMoney(summary.totalExpenses)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[#56615C] dark:text-[#A5B9A5]">
                    {t('admin.clients.summary.netIncome')}
                  </p>
                  <p className="mt-1 tabular-nums text-lg font-semibold text-[#1E2421] tabular-nums dark:text-[#F4F2EC]">
                    {formatMoney(summary.incomeMinusExpenses)}
                  </p>
                </div>
              </div>
            </div>

            {/* Client Transactions with Admin Verification Action */}
            <div className="rounded-2xl border border-[#E5E1D8] bg-white shadow-[0_1px_2px_rgba(23,61,53,0.04)] dark:border-[#223A34] dark:bg-[#132420]">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E1D8] px-6 py-4 dark:border-[#223A34]">
                <div>
                  <h3 className="font-display text-sm font-semibold text-[#1E2421] dark:text-[#F4F2EC]">
                    {t('admin.clients.transactions.title', { count: filteredClientTx.length })}
                  </h3>
                  {txStatusFilter === 'recorded' && (
                    <p className="mt-0.5 text-xs text-[#56615C] dark:text-[#A5B9A5]">
                      {t('admin.clients.transactions.unverifiedSubtitle')}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-1 rounded-xl border border-[#E5E1D8] bg-[#FAF8F4] p-1 dark:border-[#223A34] dark:bg-[#0D1916]">
                  {(
                    [
                      { id: 'all', label: t('admin.clients.transactions.filterAll', { count: clientTx.length }) },
                      { id: 'recorded', label: t('admin.clients.transactions.filterRecorded', { count: clientUnverifiedCount }) },
                      { id: 'verified', label: t('admin.clients.transactions.filterVerified', { count: clientVerifiedCount }) },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setTxStatusFilter(item.id)}
                      className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                        txStatusFilter === item.id
                          ? 'bg-[#173D35] text-white dark:bg-[#D9B66F] dark:text-[#122621]'
                          : 'text-[#56615C] hover:text-[#1E2421] dark:text-[#A5B9A5] dark:hover:text-[#F4F2EC]'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              {filteredClientTx.length === 0 ? (
                <div className="flex flex-wrap items-center justify-between gap-3 p-6 text-sm text-[#56615C] dark:text-[#A5B9A5]">
                  <span>
                    {clientTx.length === 0
                      ? t('admin.clients.transactions.emptyNone')
                      : txStatusFilter === 'recorded'
                        ? t('admin.clients.transactions.emptyAllVerified')
                        : t('admin.clients.transactions.emptyNoVerified')}
                  </span>
                  {txStatusFilter !== 'all' && clientTx.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setTxStatusFilter('all')}
                      className="text-xs font-semibold text-[#173D35] hover:underline dark:text-[#D9B66F]"
                    >
                      {t('admin.clients.transactions.showAll')}
                    </button>
                  )}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-[#E5E1D8] text-xs font-medium text-[#56615C] dark:border-[#223A34] dark:text-[#A5B9A5]">
                        <th className="px-5 py-2.5">{t('admin.clients.transactions.colDate')}</th>
                        <th className="px-4 py-2.5">{t('admin.clients.transactions.colMerchantCategory')}</th>
                        <th className="px-4 py-2.5">{t('admin.clients.transactions.colStatus')}</th>
                        <th className="px-4 py-2.5 text-right">{t('admin.clients.transactions.colAmount')}</th>
                        <th className="px-5 py-2.5 text-right">{t('admin.clients.transactions.colVerify')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EFECE4] dark:divide-[#1E332D]">
                      {filteredClientTx.map((tx) => (
                        <tr key={tx.id} className="transition-colors hover:bg-[#FAF8F4] dark:hover:bg-[#192F2A]/50">
                          <td className="px-5 py-2.5 tabular-nums text-xs text-[#56615C] tabular-nums dark:text-[#A5B9A5] whitespace-nowrap">
                            {formatDate(tx.transaction_date)}
                          </td>
                          <td className="px-4 py-2.5">
                            <p className="font-medium text-[#1E2421] dark:text-[#F4F2EC]">{tx.merchant}</p>
                            <p className="text-xs text-[#56615C] dark:text-[#A5B9A5]">
                              {translateCategory(tx.category, t)}
                            </p>
                          </td>
                          <td className="px-4 py-2.5">
                            <StatusLabel status={tx.status} />
                          </td>
                          <td
                            className={`px-4 py-2.5 text-right tabular-nums text-sm font-medium tabular-nums whitespace-nowrap ${
                              tx.type === 'income'
                                ? 'text-[#173D35] dark:text-[#A5B9A5]'
                                : 'text-[#1E2421] dark:text-[#F4F2EC]'
                            }`}
                          >
                            {tx.type === 'income' ? '+' : '-'}
                            {formatMoney(tx.amount)}
                          </td>
                          <td className="px-5 py-2.5 text-right whitespace-nowrap">
                            {tx.status === 'recorded' ? (
                              <button
                                type="button"
                                onClick={() => onVerifyTransaction(tx.id)}
                                className="inline-flex items-center gap-1 rounded-lg border border-[#D8D3C6] px-2.5 py-1 text-xs font-medium text-[#173D35] transition-colors hover:bg-[#F7F5EF] dark:border-[#2B473F] dark:text-[#D9B66F] dark:hover:bg-[#192F2A]"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5 text-[#173D35] dark:text-[#A5B9A5]" />
                                {t('admin.clients.transactions.verifyBtn')}
                              </button>
                            ) : (
                              <span className="text-xs text-[#85918B]">—</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Request Missing Document (Portal Notification + Resend Workflow) */}
            <form
              onSubmit={handleRequestSubmit}
              className="rounded-2xl border border-[#E5E1D8] bg-white p-6 shadow-[0_1px_2px_rgba(23,61,53,0.04)] dark:border-[#223A34] dark:bg-[#132420]"
            >
              <div className="flex items-center gap-2">
                <Mail className="h-4 w-4 text-[#173D35] dark:text-[#D9B66F]" />
                <h3 className="font-display text-sm font-semibold text-[#1E2421] dark:text-[#F4F2EC]">
                  {t('admin.clients.missingDoc.title', { name: activeClient.full_name })}
                </h3>
              </div>
              <p className="mt-1 text-xs text-[#56615C] dark:text-[#A5B9A5]">
                {t('admin.clients.missingDoc.description', { count: clientDocs.length })}
              </p>

              <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-[#1E2421] dark:text-[#D5DDD5]">
                    {t('admin.clients.missingDoc.docLabel')}
                  </label>
                  <input
                    type="text"
                    required
                    value={docRequestName}
                    onChange={(e) => setDocRequestName(e.target.value)}
                    placeholder={t('admin.clients.missingDoc.docPlaceholder')}
                    className="mt-1 w-full rounded-xl border border-[#D8D3C6] bg-[#FAF8F4] px-3 py-2 text-sm text-[#1E2421] outline-none transition-colors focus:border-[#173D35] focus:bg-white dark:border-[#2B473F] dark:bg-[#0D1916] dark:text-[#F4F2EC] dark:focus:border-[#D9B66F]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#1E2421] dark:text-[#D5DDD5]">
                    {t('admin.clients.missingDoc.notesLabel')}
                  </label>
                  <input
                    type="text"
                    value={docRequestNotes}
                    onChange={(e) => setDocRequestNotes(e.target.value)}
                    placeholder={t('admin.clients.missingDoc.notesPlaceholder')}
                    className="mt-1 w-full rounded-xl border border-[#D8D3C6] bg-[#FAF8F4] px-3 py-2 text-sm text-[#1E2421] outline-none transition-colors focus:border-[#173D35] focus:bg-white dark:border-[#2B473F] dark:bg-[#0D1916] dark:text-[#F4F2EC] dark:focus:border-[#D9B66F]"
                  />
                </div>
              </div>

              <div className="mt-4 flex justify-end">
                <button
                  type="submit"
                  disabled={sendingRequest || !docRequestName.trim()}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#173D35] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1F5146] disabled:opacity-50 dark:bg-[#D9B66F] dark:text-[#122621] dark:hover:bg-[#E4C687]"
                >
                  <Send className="h-3.5 w-3.5" />
                  {sendingRequest ? t('admin.clients.missingDoc.sendingBtn') : t('admin.clients.missingDoc.sendBtn')}
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
