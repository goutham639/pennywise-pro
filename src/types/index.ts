export type UserRole = 'client' | 'admin' | 'superadmin';

export type CanadianProvince =
  | 'AB'
  | 'BC'
  | 'MB'
  | 'NB'
  | 'NL'
  | 'NS'
  | 'NT'
  | 'NU'
  | 'ON'
  | 'PE'
  | 'QC'
  | 'SK'
  | 'YT';

export interface UserProfile {
  id: string;
  email: string;
  full_name: string;
  phone?: string | null;
  province: CanadianProvince;
  preferred_tax_year: number;
  role: UserRole;
  assigned_admin_id?: string | null;
  created_at: string;
}

export interface AssignmentHistoryRecord {
  id: string;
  client_id: string;
  old_admin_id: string | null;
  new_admin_id: string | null;
  changed_by: string;
  changed_at: string;
}

export interface ClientAssignment {
  id: string;
  client_id: string;
  admin_id: string;
  active: boolean;
  assigned_at: string;
}

export type TransactionType = 'income' | 'expense';
export type TransactionStatus = 'recorded' | 'verified';

export interface Transaction {
  id: string;
  client_id: string;
  created_by: string;
  type: TransactionType;
  amount: number;
  category: string;
  merchant: string;
  description: string;
  transaction_date: string; // YYYY-MM-DD
  status: TransactionStatus;
  receipt_document_id?: string | null;
  invoice_payment_id?: string | null;
  statement_import_id?: string | null;
  verified_by?: string | null;
  verified_at?: string | null;
  created_at: string;
}

export type BankStatementDirection = 'credit' | 'debit';

export interface BankStatementDuplicateInfo {
  status: 'none' | 'exact_existing' | 'possible_existing' | 'intra_statement_duplicate';
  matched_transaction_id?: string | null;
  matched_date?: string | null;
  matched_merchant?: string | null;
  matched_amount?: number | null;
  reason?: string | null;
}

export interface BankStatementTransactionItem {
  id: string;
  line_index: number;
  date: string | null;
  description: string;
  deposit: number | null;
  withdrawal: number | null;
  amount: number | null;
  direction: BankStatementDirection | null;
  transaction_type: TransactionType | null;
  category: string | null;
  currency?: string | null;
  uncertain_fields?: string[];
  line_fingerprint: string;
  duplicate_check?: BankStatementDuplicateInfo | null;
}

export interface BankStatementMetadata {
  institution: string | null;
  account_name: string | null;
  account_last4: string | null;
  period_start: string | null;
  period_end: string | null;
  currency: string;
  opening_balance: number | null;
  closing_balance: number | null;
  total_deposits: number | null;
  total_withdrawals: number | null;
}

export interface BankStatementImportRecord {
  id: string;
  document_id: string;
  client_id: string;
  transaction_id: string;
  import_batch_key: string;
  line_index: number;
  line_fingerprint: string;
  transaction_date: string;
  description: string;
  direction: BankStatementDirection;
  transaction_type: TransactionType;
  amount: number;
  category: string;
  created_by: string;
  created_at: string;
}

export type DocumentType = 'receipt' | 'invoice' | 't4' | 'statement' | 'other';
export type DocumentStatus =
  | 'Uploaded'
  | 'Processing'
  | 'Review Required'
  | 'Client Confirmed'
  | 'Confirmed'
  | 'Failed';

export interface FinancialDocument {
  id: string;
  client_id: string;
  uploaded_by: string;
  file_name: string;
  storage_path: string;
  mime_type: string;
  file_size_bytes: number;
  document_type: DocumentType;
  status: DocumentStatus;
  notes?: string | null;
  created_at: string;
  /** Optional local preview text or data URL available only in Demo Mode */
  demo_preview_text?: string;
  demo_base64?: string;
}

export interface ExtractedLineItem {
  id: string;
  item_name: string;
  quantity: number | null;
  unit_price: number | null;
  line_total: number | null;
  uncertain?: boolean;
}

export interface TaxBreakdownItem {
  label: string;
  rate_percent: number | null;
  amount: number | null;
}

export type InvoicePaymentStatus = 'unpaid' | 'partially_paid' | 'paid' | 'unknown';

export interface DocumentExtraction {
  id: string;
  document_id: string;
  client_id: string;
  suggested_transaction_type: TransactionType | null;
  suggested_date: string | null;
  suggested_amount: number | null;
  suggested_merchant: string | null;
  suggested_category: string | null;
  suggested_income: number | null;
  suggested_tax_deducted: number | null;
  suggested_subtotal?: number | null;
  suggested_tax_amount?: number | null;
  suggested_tax_breakdown?: TaxBreakdownItem[];
  suggested_currency?: string | null;
  line_items?: ExtractedLineItem[];
  invoice_number?: string | null;
  customer_name?: string | null;
  issue_date?: string | null;
  due_date?: string | null;
  payment_status?: InvoicePaymentStatus | null;
  amount_paid?: number | null;
  balance_due?: number | null;
  payment_recorded_at?: string | null;
  raw_ai_payload?: Record<string, unknown> | null;
  summary_note: string;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  confirmed_transaction_id?: string | null;
  created_at: string;
}

export type AppointmentStatus = 'Pending' | 'Confirmed' | 'Rescheduled' | 'Cancelled';

export interface Appointment {
  id: string;
  client_id: string;
  admin_id: string;
  appointment_date: string; // YYYY-MM-DD
  start_time: string; // HH:MM
  duration_minutes: number;
  reason: string;
  status: AppointmentStatus;
  admin_notes?: string | null;
  created_at: string;
}

export interface CraReference {
  id: string;
  title: string;
  titleFr?: string;
  taxYear: string;
  category: string;
  url: string;
  urlFr?: string;
  summary: string;
  summaryFr?: string;
}

export interface ChatMessage {
  id: string;
  user_id: string;
  role: 'user' | 'assistant';
  content: string;
  citations: CraReference[];
  created_at: string;
}

export type NotificationType =
  | 'appointment_confirmed'
  | 'appointment_changed'
  | 'missing_document_request'
  | 'extraction_reviewed';

export type EmailDeliveryStatus = 'sent' | 'not_configured' | 'failed' | 'skipped';

export interface PortalNotification {
  id: string;
  recipient_id: string;
  sender_id?: string | null;
  type: NotificationType;
  title: string;
  message: string;
  email_delivery_status: EmailDeliveryStatus;
  is_read: boolean;
  created_at: string;
}

export interface AuditLog {
  id: string;
  actor_id: string;
  actor_name?: string;
  target_client_id?: string | null;
  action: string;
  entity_type: string;
  entity_id?: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

export type AppMode = 'live' | 'demo';

export interface RuntimeHealth {
  geminiConfigured: boolean;
  resendConfigured: boolean;
  supabaseConfigured: boolean;
  geminiModel: string;
}

export type FinancialGoalCategory =
  | 'rrsp'
  | 'tfsa'
  | 'fhsa'
  | 'emergency_fund'
  | 'tax_reserve'
  | 'general';

export interface FinancialGoal {
  id: string;
  client_id: string;
  title: string;
  category: FinancialGoalCategory;
  target_amount: number;
  current_amount: number;
  target_date?: string | null; // YYYY-MM-DD
  tax_year: number;
  notes?: string | null;
  created_at: string;
  updated_at?: string;
}

export type ClientInquiryStatus = 'open' | 'answered' | 'closed';

export interface ClientInquiry {
  id: string;
  client_id: string;
  admin_id: string | null;
  subject: string;
  message: string;
  status: ClientInquiryStatus;
  admin_reply: string | null;
  email_delivery_status: EmailDeliveryStatus;
  created_at: string;
  updated_at: string;
  responded_at: string | null;
}

export interface ToastItem {
  id: string;
  type: 'success' | 'error' | 'info' | 'warning';
  title: string;
  description?: string;
}
