import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { HolidayGreeting } from '../components/shared/HolidayGreeting';
import { ClownBanner } from '../components/shared/ClownBanner';
import { Plus, Upload } from 'lucide-react';
import { ClientDashboard } from '../components/client/ClientDashboard';
import { PageHeader } from '../components/shared/PageHeader';
import type {
  Appointment,
  ClientInquiry,
  FinancialDocument,
  Transaction,
  TransactionType,
  UserProfile,
} from '../types';

export interface DashboardPageProps {
  profile: UserProfile;
  transactions: Transaction[];
  documents: FinancialDocument[];
  appointments: Appointment[];
  inquiries: ClientInquiry[];
  selectedTaxYear: number;
  availableTaxYears: number[];
  periodFilter: string;
  customStart: string;
  customEnd: string;
  onSelectTaxYear: (year: number) => void;
  onPeriodFilterChange: (period: string) => void;
  onCustomStartChange: (date: string) => void;
  onCustomEndChange: (date: string) => void;
  onNavigate: (
    section: string,
    options?: {
      category?: string;
      type?: 'all' | TransactionType;
      taxYear?: string;
      period?: string;
      customStart?: string;
      customEnd?: string;
      prompt?: string;
    },
  ) => void;
  onSaveTransaction: (payload: {
    id?: string;
    type: TransactionType;
    amount: number;
    category: string;
    merchant: string;
    description: string;
    transaction_date: string;
    receipt_document_id: string | null;
  }) => Promise<void>;
}

export function Dashboard({
  profile,
  transactions,
  documents,
  appointments,
  inquiries,
  selectedTaxYear,
  availableTaxYears,
  periodFilter,
  customStart,
  customEnd,
  onSelectTaxYear,
  onPeriodFilterChange,
  onCustomStartChange,
  onCustomEndChange,
  onNavigate,
  onSaveTransaction,
}: DashboardPageProps) {
  const { t } = useTranslation();
  const [openNewTxTrigger, setOpenNewTxTrigger] = useState(0);

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('dashboard.title')}
        actions={
          <>
            <button
              type="button"
              onClick={() => onNavigate('documents')}
              className="inline-flex items-center gap-1.5 rounded-2xl border border-[#DDD8CE]/90 bg-gradient-to-b from-white to-[#FAF8F3] px-3.5 py-2 text-xs font-medium text-[#173D35] shadow-[0_6px_18px_-8px_rgba(23,61,53,0.12)] transition-all duration-150 hover:-translate-y-0.5 hover:bg-[#EFECE3] hover:shadow-[0_10px_22px_-8px_rgba(23,61,53,0.16)] dark:border-[#2A443D] dark:from-[#172C26] dark:to-[#132420] dark:text-[#F4F2EC] dark:hover:bg-[#1F3A34] whitespace-nowrap shrink-0"
            >
              <Upload className="h-3.5 w-3.5" />
              {t('dashboard.uploadDocument')}
            </button>
            <button
              type="button"
              onClick={() => setOpenNewTxTrigger((n) => n + 1)}
              className="inline-flex items-center gap-1.5 rounded-2xl bg-gradient-to-b from-[#1D4B41] to-[#173D35] px-4 py-2 text-xs font-medium text-white shadow-[0_8px_20px_-8px_rgba(23,61,53,0.45)] transition-all duration-150 hover:-translate-y-0.5 hover:from-[#235A4E] hover:to-[#1C4A40] hover:shadow-[0_12px_24px_-8px_rgba(23,61,53,0.52)] dark:from-[#2E7564] dark:to-[#266254] dark:hover:from-[#368875] dark:hover:to-[#2D7362] whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              {t('dashboard.addTransaction')}
            </button>
          </>
        }
      />

      <ClownBanner />

      <HolidayGreeting onOpenTaxCenter={() => onNavigate('tax-center')} />

      <ClientDashboard
        profile={profile}
        transactions={transactions}
        documents={documents}
        appointments={appointments}
        inquiries={inquiries}
        selectedTaxYear={selectedTaxYear}
        availableTaxYears={availableTaxYears}
        periodFilter={periodFilter}
        customStart={customStart}
        customEnd={customEnd}
        openNewTxTrigger={openNewTxTrigger}
        onSelectTaxYear={onSelectTaxYear}
        onPeriodFilterChange={onPeriodFilterChange}
        onCustomStartChange={onCustomStartChange}
        onCustomEndChange={onCustomEndChange}
        onNavigate={onNavigate}
        onSaveTransaction={onSaveTransaction}
      />
    </div>
  );
}

export default Dashboard;
