import React, { useMemo } from 'react';
import {
  Activity,
  AlertCircle,
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  FileCheck2,
  Mail,
  Receipt,
  Users,
} from 'lucide-react';
import type {
  Appointment,
  AppointmentStatus,
  AuditLog,
  ClientInquiry,
  FinancialDocument,
  Transaction,
  UserProfile,
} from '../../types';
import { formatDate, formatMoney, isAppointmentPast } from '../../utils/finance';
import { KpiSparkline, type SparklinePoint } from '../shared/KpiSparkline';
import { PageHeader } from '../shared/PageHeader';
import { StatusLabel } from '../shared/UiPrimitives';
import { useTranslation } from 'react-i18next';
import { auditActionLabel } from '../../utils/auditActionLabel';

function buildRealDateSeries(isoDates: string[], cumulative = false): SparklinePoint[] {
  const cleanDays = isoDates
    .map((d) => (d || '').slice(0, 10))
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));
  if (cleanDays.length < 2) return [];

  const byMonth = new Map<string, number>();
  for (const day of cleanDays) {
    const key = day.slice(0, 7);
    byMonth.set(key, (byMonth.get(key) ?? 0) + 1);
  }

  const bucketMap = byMonth.size >= 2 ? byMonth : (() => {
    const byDay = new Map<string, number>();
    for (const day of cleanDays) {
      byDay.set(day, (byDay.get(day) ?? 0) + 1);
    }
    return byDay;
  })();

  if (bucketMap.size < 2) return [];

  let running = 0;
  return Array.from(bucketMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([label, count]) => {
      running += count;
      return { label, value: cumulative ? running : count };
    });
}

export interface AdminDashboardNavOptions {
  clientId?: string;
  reviewStatus?: 'pending' | 'all' | 'confirmed';
  documentId?: string;
  appointmentStatus?: 'all' | AppointmentStatus;
  inquiryStatus?: 'all' | 'open' | 'answered' | 'closed';
  inquiryId?: string;
  txStatus?: 'all' | 'recorded' | 'verified';
}

interface AdminDashboardProps {
  assignedClients: UserProfile[];
  transactions: Transaction[];
  documents: FinancialDocument[];
  appointments: Appointment[];
  inquiries: ClientInquiry[];
  auditLogs: AuditLog[];
  onNavigate: (section: string, options?: AdminDashboardNavOptions) => void;
  onSelectClient: (clientId: string) => void;
}

interface AttentionItem {
  id: string;
  kind: 'document' | 'inquiry' | 'appointment' | 'transaction';
  title: string;
  clientName: string;
  meta: string;
  status: React.ComponentProps<typeof StatusLabel>['status'];
  timestamp: number;
  onOpen: () => void;
}

interface ClientActivityItem {
  client: UserProfile;
  summary: string;
  date: string;
  timestamp: number;
  pendingCount: number;
}

export function AdminDashboard({
  assignedClients,
  transactions,
  documents,
  appointments,
  inquiries,
  auditLogs,
  onNavigate,
  onSelectClient,
}: AdminDashboardProps) {
  const { t } = useTranslation();
  const clientById = useMemo(
    () => new Map(assignedClients.map((c) => [c.id, c])),
    [assignedClients],
  );

  const pendingDocs = useMemo(
    () =>
      documents
        .filter(
          (d) =>
            d.status === 'Review Required' ||
            d.status === 'Client Confirmed' ||
            d.status === 'Uploaded' ||
            d.status === 'Failed',
        )
        .slice()
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()),
    [documents],
  );

  const pendingAppointments = useMemo(
    () =>
      appointments
        .filter((a) => a.status === 'Pending' && !isAppointmentPast(a))
        .slice()
        .sort((a, b) =>
          `${a.appointment_date} ${a.start_time}`.localeCompare(`${b.appointment_date} ${b.start_time}`),
        ),
    [appointments],
  );

  const openInquiries = useMemo(
    () =>
      inquiries
        .filter((i) => i.status === 'open')
        .slice()
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()),
    [inquiries],
  );

  const unverifiedTransactions = useMemo(
    () => transactions.filter((t) => t.status === 'recorded'),
    [transactions],
  );

  const unverifiedByClient = useMemo(() => {
    const map = new Map<string, { count: number; totalAmount: number; latestDate: string }>();
    for (const tx of unverifiedTransactions) {
      const existing = map.get(tx.client_id);
      if (!existing) {
        map.set(tx.client_id, {
          count: 1,
          totalAmount: Number(tx.amount) || 0,
          latestDate: tx.transaction_date,
        });
      } else {
        existing.count += 1;
        existing.totalAmount += Number(tx.amount) || 0;
        if (tx.transaction_date > existing.latestDate) {
          existing.latestDate = tx.transaction_date;
        }
      }
    }
    return map;
  }, [unverifiedTransactions]);

  const firstClientWithUnverified = useMemo(() => {
    let bestClientId: string | undefined;
    let bestCount = 0;
    for (const client of assignedClients) {
      const count = unverifiedByClient.get(client.id)?.count ?? 0;
      if (count > bestCount) {
        bestCount = count;
        bestClientId = client.id;
      }
    }
    return bestClientId;
  }, [assignedClients, unverifiedByClient]);

  // Unified, compact Requires Attention task list drawn strictly from real Supabase records
  const attentionItems = useMemo<AttentionItem[]>(() => {
    const items: AttentionItem[] = [];

    for (const doc of pendingDocs.slice(0, 3)) {
      const client = clientById.get(doc.client_id);
      items.push({
        id: `doc-${doc.id}`,
        kind: 'document',
        title: doc.file_name,
        clientName: client?.full_name ?? t('admin.dashboard.attention.defaultClientName'),
        meta: t('admin.dashboard.attention.docMeta', { date: formatDate(doc.created_at) }),
        status: doc.status,
        timestamp: new Date(doc.created_at).getTime(),
        onOpen: () =>
          onNavigate('admin-reviews', {
            reviewStatus: 'pending',
            documentId: doc.id,
          }),
      });
    }

    for (const inq of openInquiries.slice(0, 2)) {
      const client = clientById.get(inq.client_id);
      items.push({
        id: `inq-${inq.id}`,
        kind: 'inquiry',
        title: inq.subject,
        clientName: client?.full_name ?? t('admin.dashboard.attention.defaultClientName'),
        meta: t('admin.dashboard.attention.inquiryMeta', { date: formatDate(inq.created_at) }),
        status: inq.status,
        timestamp: new Date(inq.created_at).getTime(),
        onOpen: () =>
          onNavigate('admin-inquiries', {
            inquiryStatus: 'open',
            inquiryId: inq.id,
          }),
      });
    }

    for (const apt of pendingAppointments.slice(0, 2)) {
      const client = clientById.get(apt.client_id);
      items.push({
        id: `apt-${apt.id}`,
        kind: 'appointment',
        title: apt.reason || t('admin.dashboard.attention.appointmentDefaultTitle'),
        clientName: client?.full_name ?? t('admin.dashboard.attention.defaultClientName'),
        meta: t('admin.dashboard.attention.appointmentMeta', {
          date: formatDate(apt.appointment_date),
          time: apt.start_time,
        }),
        status: apt.status,
        timestamp: new Date(apt.created_at).getTime(),
        onOpen: () =>
          onNavigate('admin-appointments', {
            appointmentStatus: 'Pending',
          }),
      });
    }

    for (const [clientId, stats] of unverifiedByClient.entries()) {
      const client = clientById.get(clientId);
      if (!client) continue;
      items.push({
        id: `tx-${clientId}`,
        kind: 'transaction',
        title: t('admin.dashboard.attention.unverifiedTxTitle', {
          count: stats.count,
          amount: formatMoney(stats.totalAmount),
        }),
        clientName: client.full_name,
        meta: t('admin.dashboard.attention.txMeta', { date: formatDate(stats.latestDate) }),
        status: 'recorded',
        timestamp: new Date(stats.latestDate).getTime(),
        onOpen: () => {
          onSelectClient(client.id);
          onNavigate('admin-clients', {
            clientId: client.id,
            txStatus: 'recorded',
          });
        },
      });
    }

    return items.sort((a, b) => b.timestamp - a.timestamp).slice(0, 6);
  }, [
    pendingDocs,
    openInquiries,
    pendingAppointments,
    unverifiedByClient,
    clientById,
    onNavigate,
    onSelectClient,
    t,
  ]);

  // Compact Recent Client Activity replacing the large full Assigned Clients table
  const recentClientActivity = useMemo<ClientActivityItem[]>(() => {
    return assignedClients
      .map((client) => {
        let latestSummary = t('admin.dashboard.recentActivity.taxYearActive', {
          year: client.preferred_tax_year,
        });
        let latestDate = client.created_at;
        let latestTs = new Date(client.created_at).getTime() || 0;

        for (const doc of documents) {
          if (doc.client_id !== client.id) continue;
          const ts = new Date(doc.created_at).getTime() || 0;
          if (ts >= latestTs) {
            latestTs = ts;
            latestDate = doc.created_at;
            latestSummary = t('admin.dashboard.recentActivity.uploadedDoc', {
              fileName: doc.file_name,
            });
          }
        }

        for (const inq of inquiries) {
          if (inq.client_id !== client.id) continue;
          const ts = new Date(inq.created_at).getTime() || 0;
          if (ts >= latestTs) {
            latestTs = ts;
            latestDate = inq.created_at;
            latestSummary = t('admin.dashboard.recentActivity.inquirySubject', {
              subject: inq.subject,
            });
          }
        }

        for (const apt of appointments) {
          if (apt.client_id !== client.id) continue;
          const ts = new Date(apt.created_at).getTime() || 0;
          if (ts >= latestTs) {
            latestTs = ts;
            latestDate = apt.created_at;
            latestSummary = t('admin.dashboard.recentActivity.consultationMeta', {
              status: apt.status.toLowerCase(),
              date: formatDate(apt.appointment_date),
            });
          }
        }

        for (const tx of transactions) {
          if (tx.client_id !== client.id) continue;
          const ts = new Date(tx.created_at || tx.transaction_date).getTime() || 0;
          if (ts >= latestTs) {
            latestTs = ts;
            latestDate = tx.transaction_date;
            latestSummary =
              tx.type === 'income'
                ? t('admin.dashboard.recentActivity.recordedIncome', {
                    amount: formatMoney(tx.amount),
                  })
                : t('admin.dashboard.recentActivity.recordedExpense', {
                    amount: formatMoney(tx.amount),
                  });
          }
        }

        const pendingForClient =
          documents.filter(
            (d) =>
              d.client_id === client.id &&
              (d.status === 'Review Required' ||
                d.status === 'Client Confirmed' ||
                d.status === 'Uploaded' ||
                d.status === 'Failed'),
          ).length +
          inquiries.filter((i) => i.client_id === client.id && i.status === 'open').length +
          (unverifiedByClient.get(client.id)?.count ?? 0);

        return {
          client,
          summary: latestSummary,
          date: latestDate,
          timestamp: latestTs,
          pendingCount: pendingForClient,
        };
      })
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, 5);
  }, [assignedClients, documents, inquiries, appointments, transactions, unverifiedByClient, t]);

  const totalPendingTasks =
    pendingDocs.length + pendingAppointments.length + openInquiries.length + unverifiedTransactions.length;

  // Real-data trend series strictly derived from existing record timestamps
  const clientTrendData = useMemo(
    () => buildRealDateSeries(assignedClients.map((c) => c.created_at), true),
    [assignedClients],
  );
  const pendingDocsTrendData = useMemo(
    () => buildRealDateSeries(pendingDocs.map((d) => d.created_at)),
    [pendingDocs],
  );
  const pendingAptTrendData = useMemo(
    () => buildRealDateSeries(pendingAppointments.map((a) => a.appointment_date || a.created_at)),
    [pendingAppointments],
  );
  const openInquiryTrendData = useMemo(
    () => buildRealDateSeries(openInquiries.map((i) => i.created_at)),
    [openInquiries],
  );
  const unverifiedTxTrendData = useMemo(
    () => buildRealDateSeries(unverifiedTransactions.map((t) => t.transaction_date || t.created_at)),
    [unverifiedTransactions],
  );

  return (
    <div className="space-y-6">
      <PageHeader title={t('admin.dashboard.title')} />

      {/* Connected Interactive Overview KPI Cards */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        {/* 1. Assigned Clients */}
        <button
          type="button"
          onClick={() => onNavigate('admin-clients')}
          className="group w-full cursor-pointer overflow-hidden rounded-[24px] border border-[#9FCAB4] bg-gradient-to-br from-[#D5ECE0] via-[#E5F4EC] to-[#F3FAF6] p-5 text-left shadow-[0_12px_28px_-10px_rgba(23,61,53,0.18),0_3px_10px_-3px_rgba(23,61,53,0.08)] transition-all duration-200 hover:-translate-y-0.5 hover:border-[#6EA88C] hover:shadow-[0_18px_36px_-10px_rgba(23,61,53,0.24),0_6px_14px_-3px_rgba(23,61,53,0.12)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#173D35]/50 dark:border-[#2E5E4E] dark:from-[#163B30] dark:via-[#143028] dark:to-[#102620] dark:shadow-[0_14px_34px_-10px_rgba(0,0,0,0.5)] dark:hover:border-[#498C76] dark:focus-visible:ring-[#D9B66F]/50"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#173D35] text-[#ECF8F2] shadow-[0_4px_12px_-2px_rgba(23,61,53,0.38)] ring-4 ring-[#173D35]/10 transition-transform duration-200 group-hover:scale-105 dark:bg-[#236350] dark:text-[#D8FAEA] dark:ring-[#7CD4B2]/15">
              <Users className="h-4 w-4" />
            </span>
            <ArrowUpRight className="h-4 w-4 text-[#356355] transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#11332B] dark:text-[#86BFA9] dark:group-hover:text-[#D9B66F]" />
          </div>
          <p className="mt-3.5 text-xs font-semibold text-[#1D4A3E] dark:text-[#B9D9CB]">
            {t('admin.dashboard.kpi.assignedClients')}
          </p>
          <div className="mt-1 flex items-end justify-between gap-2">
            <p className="tabular-nums text-2xl font-bold text-[#11332B] dark:text-[#96E6C6]">
              {assignedClients.length}
            </p>
            <KpiSparkline
              data={clientTrendData}
              className="h-9 w-18 shrink-0 [--spark-stroke:#146C51] dark:[--spark-stroke:#6EE0B6]"
            />
          </div>
          <p className="mt-1.5 text-xs text-[#3C6659] dark:text-[#9AB9AC]">
            {t('admin.dashboard.kpi.openClients')}
          </p>
        </button>

        {/* 2. Documents Awaiting Review */}
        <button
          type="button"
          onClick={() => onNavigate('admin-reviews', { reviewStatus: 'pending' })}
          className="group w-full cursor-pointer overflow-hidden rounded-[24px] border border-[#DFC484] bg-gradient-to-br from-[#F4E4BC] via-[#F9EED2] to-[#FDF8EB] p-5 text-left shadow-[0_12px_28px_-10px_rgba(154,113,36,0.18),0_3px_10px_-3px_rgba(154,113,36,0.08)] transition-all duration-200 hover:-translate-y-0.5 hover:border-[#C5A253] hover:shadow-[0_18px_36px_-10px_rgba(154,113,36,0.25),0_6px_14px_-3px_rgba(154,113,36,0.12)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9A6E1C]/50 dark:border-[#5D4E29] dark:from-[#342C16] dark:via-[#292415] dark:to-[#1F1D14] dark:shadow-[0_14px_34px_-10px_rgba(0,0,0,0.5)] dark:hover:border-[#856F39] dark:focus-visible:ring-[#D9B66F]/50"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#9A6E1C] text-[#FFF9EC] shadow-[0_4px_12px_-2px_rgba(154,110,28,0.38)] ring-4 ring-[#9A6E1C]/12 transition-transform duration-200 group-hover:scale-105 dark:bg-[#8A621B] dark:text-[#FFF0CE] dark:ring-[#D9B66F]/15">
              <FileCheck2 className="h-4 w-4" />
            </span>
            <ArrowUpRight className="h-4 w-4 text-[#876421] transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#5B400F] dark:text-[#D1B26D] dark:group-hover:text-[#F4E0AE]" />
          </div>
          <p className="mt-3.5 text-xs font-semibold text-[#634813] dark:text-[#E6CF99]">
            {t('admin.dashboard.kpi.awaitingReview')}
          </p>
          <div className="mt-1 flex items-end justify-between gap-2">
            <p className="tabular-nums text-2xl font-bold text-[#7A5410] dark:text-[#E8C97E]">
              {pendingDocs.length}
            </p>
            <KpiSparkline
              data={pendingDocsTrendData}
              className="h-9 w-18 shrink-0 [--spark-stroke:#A87214] dark:[--spark-stroke:#E5C26E]"
            />
          </div>
          <p className="mt-1.5 text-xs text-[#735A28] dark:text-[#C5B386]">
            {t('admin.dashboard.kpi.openReviewQueue')}
          </p>
        </button>

        {/* 3. Pending Appointment Requests */}
        <button
          type="button"
          onClick={() => onNavigate('admin-appointments', { appointmentStatus: 'Pending' })}
          className="group w-full cursor-pointer overflow-hidden rounded-[24px] border border-[#9EC7C4] bg-gradient-to-br from-[#D3E8E6] via-[#E3F2F0] to-[#F2FAF9] p-5 text-left shadow-[0_12px_28px_-10px_rgba(28,90,85,0.18),0_3px_10px_-3px_rgba(28,90,85,0.08)] transition-all duration-200 hover:-translate-y-0.5 hover:border-[#6EA8A3] hover:shadow-[0_18px_36px_-10px_rgba(28,90,85,0.24),0_6px_14px_-3px_rgba(28,90,85,0.12)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1C5A55]/50 dark:border-[#2C5B5A] dark:from-[#163838] dark:via-[#142D2E] dark:to-[#102424] dark:shadow-[0_14px_34px_-10px_rgba(0,0,0,0.5)] dark:hover:border-[#478786] dark:focus-visible:ring-[#D9B66F]/50"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#1C5A55] text-[#ECFAF8] shadow-[0_4px_12px_-2px_rgba(28,90,85,0.38)] ring-4 ring-[#1C5A55]/12 transition-transform duration-200 group-hover:scale-105 dark:bg-[#236A65] dark:text-[#D8F7F4] dark:ring-[#7CD4CE]/15">
              <Calendar className="h-4 w-4" />
            </span>
            <ArrowUpRight className="h-4 w-4 text-[#346E69] transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#12403C] dark:text-[#86C7C2] dark:group-hover:text-[#D9B66F]" />
          </div>
          <p className="mt-3.5 text-xs font-semibold text-[#1B4B47] dark:text-[#B4DCD9]">
            {t('admin.dashboard.kpi.pendingAppointments')}
          </p>
          <div className="mt-1 flex items-end justify-between gap-2">
            <p className="tabular-nums text-2xl font-bold text-[#123A37] dark:text-[#92E3DC]">
              {pendingAppointments.length}
            </p>
            <KpiSparkline
              data={pendingAptTrendData}
              className="h-9 w-18 shrink-0 [--spark-stroke:#1B6E68] dark:[--spark-stroke:#6ED8D0]"
            />
          </div>
          <p className="mt-1.5 text-xs text-[#396763] dark:text-[#96BDB9]">
            {t('admin.dashboard.kpi.reviewAppointments')}
          </p>
        </button>

        {/* 4. Open Client Inquiries */}
        <button
          type="button"
          onClick={() => onNavigate('admin-inquiries', { inquiryStatus: 'open' })}
          className="group w-full cursor-pointer overflow-hidden rounded-[24px] border border-[#E5BF98] bg-gradient-to-br from-[#F6E1C8] via-[#FBECE0] to-[#FEF7F1] p-5 text-left shadow-[0_12px_28px_-10px_rgba(176,100,34,0.18),0_3px_10px_-3px_rgba(176,100,34,0.08)] transition-all duration-200 hover:-translate-y-0.5 hover:border-[#CF9B68] hover:shadow-[0_18px_36px_-10px_rgba(176,100,34,0.24),0_6px_14px_-3px_rgba(176,100,34,0.12)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B06422]/50 dark:border-[#61452A] dark:from-[#362617] dark:via-[#2B2016] dark:to-[#211A14] dark:shadow-[0_14px_34px_-10px_rgba(0,0,0,0.5)] dark:hover:border-[#8B623B] dark:focus-visible:ring-[#D9B66F]/50"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#B06422] text-[#FFF7EF] shadow-[0_4px_12px_-2px_rgba(176,100,34,0.38)] ring-4 ring-[#B06422]/12 transition-transform duration-200 group-hover:scale-105 dark:bg-[#9B581E] dark:text-[#FFEAD6] dark:ring-[#EAB582]/15">
              <Mail className="h-4 w-4" />
            </span>
            <ArrowUpRight className="h-4 w-4 text-[#8E5624] transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#5E3512] dark:text-[#DFAC7C] dark:group-hover:text-[#F5D3B0]" />
          </div>
          <p className="mt-3.5 text-xs font-semibold text-[#6D3F16] dark:text-[#EBC8A6]">
            {t('admin.dashboard.kpi.openInquiries')}
          </p>
          <div className="mt-1 flex items-end justify-between gap-2">
            <p className="tabular-nums text-2xl font-bold text-[#854914] dark:text-[#F1BE8B]">
              {openInquiries.length}
            </p>
            <KpiSparkline
              data={openInquiryTrendData}
              className="h-9 w-18 shrink-0 [--spark-stroke:#B8651D] dark:[--spark-stroke:#EDA96B]"
            />
          </div>
          <p className="mt-1.5 text-xs text-[#7D532E] dark:text-[#C9AD92]">
            {t('admin.dashboard.kpi.filterInquiries')}
          </p>
        </button>

        {/* 5. Unverified Transactions */}
        <button
          type="button"
          onClick={() =>
            onNavigate('admin-clients', {
              clientId: firstClientWithUnverified,
              txStatus: 'recorded',
            })
          }
          className="group w-full cursor-pointer overflow-hidden rounded-[24px] border border-[#E6B19E] bg-gradient-to-br from-[#F9DDD2] via-[#FBEAE3] to-[#FEF5F1] p-5 text-left shadow-[0_12px_28px_-10px_rgba(184,87,66,0.18),0_3px_10px_-3px_rgba(184,87,66,0.08)] transition-all duration-200 hover:-translate-y-0.5 hover:border-[#D48A71] hover:shadow-[0_18px_36px_-10px_rgba(184,87,66,0.24),0_6px_14px_-3px_rgba(184,87,66,0.12)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B84E38]/50 dark:border-[#5D3930] dark:from-[#38211C] dark:via-[#2C1C19] dark:to-[#211816] dark:shadow-[0_14px_34px_-10px_rgba(0,0,0,0.5)] dark:hover:border-[#845044] dark:focus-visible:ring-[#D9B66F]/50"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#B84E38] text-[#FFF4F0] shadow-[0_4px_12px_-2px_rgba(184,78,56,0.38)] ring-4 ring-[#B84E38]/12 transition-transform duration-200 group-hover:scale-105 dark:bg-[#9C4230] dark:text-[#FFE2D8] dark:ring-[#F4A28C]/15">
              <Receipt className="h-4 w-4" />
            </span>
            <ArrowUpRight className="h-4 w-4 text-[#934535] transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#5E251A] dark:text-[#E59B88] dark:group-hover:text-[#FAD0C5]" />
          </div>
          <p className="mt-3.5 text-xs font-semibold text-[#6E3426] dark:text-[#E8BDB0]">
            {t('admin.dashboard.kpi.unverifiedTransactions')}
          </p>
          <div className="mt-1 flex items-end justify-between gap-2">
            <p className="tabular-nums text-2xl font-bold text-[#9C3824] dark:text-[#F69D85]">
              {unverifiedTransactions.length}
            </p>
            <KpiSparkline
              data={unverifiedTxTrendData}
              className="h-9 w-18 shrink-0 [--spark-stroke:#C24A32] dark:[--spark-stroke:#F69D85]"
            />
          </div>
          <p className="mt-1.5 text-xs text-[#7E473A] dark:text-[#C7A198]">
            {t('admin.dashboard.kpi.verifyTransactions')}
          </p>
        </button>
      </section>

      {/* Main Two-Column Overview: Requires Attention + Compact Recent Client Activity */}
      <section className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Left: Compact Requires Attention Queue */}
        <div className="overflow-hidden rounded-[24px] border border-[#E6E2D8]/85 bg-gradient-to-br from-white via-[#FDFCF9] to-[#F7F4EC]/75 shadow-[0_12px_32px_-12px_rgba(23,61,53,0.10),0_2px_10px_-2px_rgba(23,61,53,0.04)] xl:col-span-7 dark:border-[#223A34] dark:from-[#162924] dark:via-[#132420] dark:to-[#0F1E1A] dark:shadow-[0_14px_34px_-12px_rgba(0,0,0,0.42)]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E1D8] px-6 py-4 dark:border-[#223A34]">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 text-[#9A7124] dark:text-[#D9B66F]" />
              <div>
                <h2 className="font-display text-base font-semibold text-[#1E2421] dark:text-[#F4F2EC]">
                  {t('admin.dashboard.attention.title')}
                </h2>
                <p className="text-xs text-[#56615C] dark:text-[#A5B9A5]">
                  {t('admin.dashboard.attention.description')}
                </p>
              </div>
            </div>
            <span className="tabular-nums text-xs font-semibold text-[#56615C] tabular-nums dark:text-[#A5B9A5]">
              {t('admin.dashboard.attention.pendingCount', { count: totalPendingTasks })}
            </span>
          </div>

          {attentionItems.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
              <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#EAF3EC] text-[#173D35] dark:bg-[#19342D] dark:text-[#8FD9B8]">
                <CheckCircle2 className="h-5 w-5" />
              </span>
              <p className="mt-3 text-sm font-semibold text-[#1E2421] dark:text-[#F4F2EC]">
                {t('admin.dashboard.attention.emptyTitle')}
              </p>
              <p className="mt-1 max-w-sm text-xs text-[#56615C] dark:text-[#A5B9A5]">
                {t('admin.dashboard.attention.emptyDescription')}
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-[#EFECE4] dark:divide-[#1E332D]">
              {attentionItems.map((item) => {
                const Icon =
                  item.kind === 'document'
                    ? FileCheck2
                    : item.kind === 'inquiry'
                      ? Mail
                      : item.kind === 'appointment'
                        ? Calendar
                        : Receipt;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={item.onOpen}
                      className="group flex w-full cursor-pointer items-center justify-between gap-4 px-6 py-3.5 text-left transition-colors hover:bg-[#FAF8F4] dark:hover:bg-[#192F2A]/60"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#F4F2EC] text-[#173D35] dark:bg-[#192F2A] dark:text-[#D9B66F]">
                          <Icon className="h-4 w-4" />
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-[#1E2421] dark:text-[#F4F2EC]">
                            {item.title}
                          </p>
                          <p className="mt-0.5 truncate text-xs text-[#56615C] dark:text-[#A5B9A5]">
                            {item.clientName} · {item.meta}
                          </p>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-3">
                        <StatusLabel status={item.status} />
                        <ArrowUpRight className="h-4 w-4 text-[#85918B] transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#173D35] dark:group-hover:text-[#D9B66F]" />
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Right: Compact Recent Client Activity + Slim Audit Shortcut */}
        <div className="space-y-6 xl:col-span-5">
          <div className="overflow-hidden rounded-[24px] border border-[#E6E2D8]/85 bg-gradient-to-br from-white via-[#FDFCF9] to-[#F7F4EC]/75 shadow-[0_12px_32px_-12px_rgba(23,61,53,0.10),0_2px_10px_-2px_rgba(23,61,53,0.04)] dark:border-[#223A34] dark:from-[#162924] dark:via-[#132420] dark:to-[#0F1E1A] dark:shadow-[0_14px_34px_-12px_rgba(0,0,0,0.42)]">
            <div className="flex items-center justify-between gap-2 border-b border-[#E5E1D8] px-5 py-4 dark:border-[#223A34]">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-[#173D35] dark:text-[#D9B66F]" />
                <h2 className="font-display text-sm font-semibold text-[#1E2421] dark:text-[#F4F2EC]">
                  {t('admin.dashboard.recentActivity.title')}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('admin-clients')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#173D35] hover:underline dark:text-[#D9B66F] whitespace-nowrap"
              >
                {t('admin.dashboard.recentActivity.viewAll')}
                <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {recentClientActivity.length === 0 ? (
              <p className="p-5 text-xs text-[#56615C] dark:text-[#A5B9A5]">
                {t('admin.dashboard.recentActivity.empty')}
              </p>
            ) : (
              <ul className="divide-y divide-[#EFECE4] dark:divide-[#1E332D]">
                {recentClientActivity.map(({ client, summary, date, pendingCount }) => (
                  <li key={client.id}>
                    <button
                      type="button"
                      onClick={() => {
                        onSelectClient(client.id);
                        onNavigate('admin-clients', { clientId: client.id });
                      }}
                      className="group flex w-full cursor-pointer items-center justify-between gap-3 px-5 py-3.5 text-left transition-colors hover:bg-[#FAF8F4] dark:hover:bg-[#192F2A]/60"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="truncate text-sm font-medium text-[#1E2421] dark:text-[#F4F2EC]">
                            {client.full_name}
                          </p>
                          <span className="tabular-nums text-[11px] text-[#6B7671] dark:text-[#9AA9A2]">
                            {client.province}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-xs text-[#56615C] dark:text-[#A5B9A5]">
                          {summary} · {formatDate(date)}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        {pendingCount > 0 && (
                          <span className="tabular-nums text-[11px] font-semibold text-[#9C6F1E] dark:text-[#D9B66F]">
                            {t('admin.dashboard.recentActivity.openCount', { count: pendingCount })}
                          </span>
                        )}
                        <ArrowUpRight className="h-3.5 w-3.5 text-[#85918B] transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#173D35] dark:group-hover:text-[#D9B66F]" />
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="overflow-hidden rounded-[24px] border border-[#E6E2D8]/85 bg-gradient-to-br from-white via-[#FDFCF9] to-[#F7F4EC]/75 shadow-[0_12px_32px_-12px_rgba(23,61,53,0.10),0_2px_10px_-2px_rgba(23,61,53,0.04)] dark:border-[#223A34] dark:from-[#162924] dark:via-[#132420] dark:to-[#0F1E1A] dark:shadow-[0_14px_34px_-12px_rgba(0,0,0,0.42)]">
            <div className="flex items-center justify-between gap-2 border-b border-[#E5E1D8] px-5 py-3.5 dark:border-[#223A34]">
              <div className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-[#173D35] dark:text-[#D9B66F]" />
                <h2 className="font-display text-sm font-semibold text-[#1E2421] dark:text-[#F4F2EC]">
                  {t('admin.dashboard.auditTrail.title')}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('admin-audit')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#173D35] hover:underline dark:text-[#D9B66F] whitespace-nowrap"
              >
                {t('admin.dashboard.auditTrail.auditRecords')}
                <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            </div>
            {auditLogs.length === 0 ? (
              <p className="p-5 text-xs text-[#56615C] dark:text-[#A5B9A5]">
                {t('admin.dashboard.auditTrail.empty')}
              </p>
            ) : (
              <ul className="divide-y divide-[#EFECE4] dark:divide-[#1E332D]">
                {auditLogs.slice(0, 3).map((log) => (
                  <li key={log.id} className="px-5 py-3">
                    <p className="text-xs font-medium text-[#1E2421] dark:text-[#F4F2EC]">
                      {auditActionLabel(log.action, t)}
                    </p>
                    <p className="mt-0.5 text-xs text-[#56615C] dark:text-[#A5B9A5]">
                      {log.actor_name || t('admin.dashboard.auditTrail.fallbackUser')} · {formatDate(log.created_at)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
