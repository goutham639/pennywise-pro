import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Download, Plus } from 'lucide-react';
import { TransactionsView } from '../components/client/TransactionsView';
import { PageHeader } from '../components/shared/PageHeader';
import type { FinancialDocument, Transaction, TransactionType } from '../types';
import { exportTransactionsToCsv } from '../utils/finance';

export interface TransactionsInitialFilters {
  category?: string;
  type?: 'all' | TransactionType;
  taxYear?: string;
  period?: string;
  customStart?: string;
  customEnd?: string;
  nonce: number;
}

export interface TransactionsPageProps {
  transactions: Transaction[];
  documents: FinancialDocument[];
  initialFilters: TransactionsInitialFilters | null;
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
  onDeleteTransaction: (id: string) => Promise<void>;
}

export function Transactions({
  transactions,
  documents,
  initialFilters,
  onSaveTransaction,
  onDeleteTransaction,
}: TransactionsPageProps) {
  const { t } = useTranslation();
  const [filteredForExport, setFilteredForExport] = useState<Transaction[]>(transactions);
  const [openNewTxTrigger, setOpenNewTxTrigger] = useState(0);

  return (
    <div className="space-y-6">
      <PageHeader title={t('transactionsPage.title')} />

      <TransactionsView
        transactions={transactions}
        documents={documents}
        initialCategoryFilter={initialFilters?.category}
        initialTypeFilter={initialFilters?.type}
        initialTaxYear={initialFilters?.taxYear}
        initialPeriodFilter={initialFilters?.period}
        initialCustomStart={initialFilters?.customStart}
        initialCustomEnd={initialFilters?.customEnd}
        filterResetKey={initialFilters?.nonce}
        openNewTxTrigger={openNewTxTrigger}
        onFilteredTransactionsChange={setFilteredForExport}
        onSaveTransaction={onSaveTransaction}
        onDeleteTransaction={onDeleteTransaction}
      />
    </div>
  );
}

export default Transactions;
