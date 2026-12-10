import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Upload } from 'lucide-react';
import { TaxCenterView } from '../components/client/TaxCenterView';
import { PageHeader } from '../components/shared/PageHeader';
import { TaxYearSelector } from '../components/shared/TaxYearSelector';
import { uploadLiveDocument } from '../services/dataService';
import type {
  AppMode,
  DocumentExtraction,
  DocumentType,
  FinancialDocument,
  ToastItem,
  Transaction,
  TransactionType,
  UserProfile,
} from '../types';

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Could not read file contents.'));
    reader.readAsDataURL(file);
  });
}

export interface TaxCenterPageProps {
  mode: AppMode;
  profile: UserProfile;
  transactions: Transaction[];
  documents: FinancialDocument[];
  extractions: DocumentExtraction[];
  selectedTaxYear: number;
  availableTaxYears: number[];
  onSelectTaxYear: (year: number) => void;
  setDocuments: React.Dispatch<React.SetStateAction<FinancialDocument[]>>;
  appendAudit: (
    action: string,
    entityType: string,
    targetClientId: string | null,
    metadata: Record<string, unknown>,
    entityId?: string,
  ) => Promise<void>;
  pushToast: (type: ToastItem['type'], title: string, description?: string) => void;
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
}

export function TaxCenter({
  mode,
  profile,
  transactions,
  documents,
  extractions,
  selectedTaxYear,
  availableTaxYears,
  onSelectTaxYear,
  setDocuments,
  appendAudit,
  pushToast,
  onNavigate,
}: TaxCenterPageProps) {
  const { t } = useTranslation();
  const [openUploadTrigger, setOpenUploadTrigger] = useState(0);

  const handleUploadDocument = async (file: File, docType: DocumentType, notes: string) => {
    if (mode === 'live') {
      const uploaded = await uploadLiveDocument(file, profile.id, docType, notes);
      setDocuments((prev) => [uploaded, ...prev]);
      await appendAudit('document_uploaded', 'document', profile.id, { file_name: file.name }, uploaded.id);
      pushToast('success', 'Your document has been uploaded.', 'Saved securely in Supabase Private Storage.');
      return;
    }

    const base64 = await fileToBase64(file);
    const demoDoc: FinancialDocument = {
      id: `doc-${Date.now()}`,
      client_id: profile.id,
      uploaded_by: profile.id,
      file_name: file.name,
      storage_path: `${profile.id}/${Date.now()}_${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`,
      mime_type: file.type,
      file_size_bytes: file.size,
      document_type: docType,
      status: 'Uploaded',
      notes: notes || null,
      created_at: new Date().toISOString(),
      demo_base64: base64,
    };
    setDocuments((prev) => [demoDoc, ...prev]);
    pushToast('success', 'Your document has been uploaded.', 'Staged in Demo Vault — run Gemini extraction to review details.');
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('taxCenter.title')}
        actions={
          <>
            <TaxYearSelector
              years={availableTaxYears}
              selectedYear={selectedTaxYear}
              onChange={onSelectTaxYear}
            />
            <button
              type="button"
              onClick={() => setOpenUploadTrigger((n) => n + 1)}
              className="inline-flex items-center gap-1.5 rounded-2xl bg-gradient-to-b from-[#1D4B41] to-[#173D35] px-4 py-2 text-xs font-medium text-white shadow-[0_8px_20px_-8px_rgba(23,61,53,0.45)] transition-all duration-150 hover:-translate-y-0.5 hover:from-[#235A4E] hover:to-[#1C4A40] hover:shadow-[0_12px_24px_-8px_rgba(23,61,53,0.52)] dark:from-[#2E7564] dark:to-[#266254] dark:hover:from-[#368875] dark:hover:to-[#2D7362] whitespace-nowrap shrink-0"
            >
              <Upload className="h-3.5 w-3.5" />
              {t('taxCenter.uploadTaxSlip')}
            </button>
          </>
        }
      />

      <TaxCenterView
        profile={profile}
        transactions={transactions}
        documents={documents}
        extractions={extractions}
        selectedYear={selectedTaxYear}
        openUploadTrigger={openUploadTrigger}
        onUploadDocument={handleUploadDocument}
        onNavigate={onNavigate}
      />
    </div>
  );
}

export default TaxCenter;
