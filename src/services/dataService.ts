import { supabase } from '../lib/supabase';
import type {
  Appointment,
  AssignmentHistoryRecord,
  AuditLog,
  BankStatementDirection,
  BankStatementImportRecord,
  BankStatementMetadata,
  ChatMessage,
  ClientAssignment,
  ClientInquiry,
  CraReference,
  DocumentExtraction,
  DocumentType,
  EmailDeliveryStatus,
  FinancialDocument,
  FinancialGoal,
  FinancialGoalCategory,
  PortalNotification,
  RuntimeHealth,
  Transaction,
  TransactionType,
  UserProfile,
} from '../types';
import {
  normalizeInvoicePaymentStatus,
  normalizeLineItems,
  normalizeTaxBreakdown,
  parseOptionalNonNegativeNumber,
} from '../utils/itemizedExtraction';

export interface EmailSendResult {
  configured: boolean;
  delivered: boolean;
  emailStatus: EmailDeliveryStatus;
  message: string;
}

export async function fetchRuntimeHealth(): Promise<RuntimeHealth> {
  try {
    const res = await fetch('/api/health');
    if (!res.ok) throw new Error('Health endpoint unavailable');
    return (await res.json()) as RuntimeHealth;
  } catch {
    return {
      geminiConfigured: false,
      resendConfigured: false,
      supabaseConfigured: Boolean(supabase),
      geminiModel: 'gemini-4-hydrogen',
    };
  }
}

function isMissingTableError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const code = error.code ?? '';
  const msg = (error.message ?? '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('could not find the table') ||
    msg.includes('relation "public.financial_goals" does not exist') ||
    msg.includes('does not exist')
  );
}

export async function loadLiveWorkspaceData(profile: UserProfile): Promise<{
  profiles: UserProfile[];
  assignments: ClientAssignment[];
  transactions: Transaction[];
  documents: FinancialDocument[];
  extractions: DocumentExtraction[];
  appointments: Appointment[];
  notifications: PortalNotification[];
  chatMessages: ChatMessage[];
  auditLogs: AuditLog[];
  financialGoals: FinancialGoal[];
  goalsTableReady: boolean;
  statementImports: BankStatementImportRecord[];
  bankStatementImportReady: boolean;
  clientInquiries: ClientInquiry[];
  assignmentHistory: AssignmentHistoryRecord[];
}> {
  if (!supabase) {
    throw new Error('Supabase client is not configured.');
  }

  const [
    profilesRes,
    assignmentsRes,
    txRes,
    docsRes,
    extRes,
    aptRes,
    notifRes,
    chatRes,
    auditRes,
    goalsRes,
    statementImportsRes,
    inquiriesRes,
    assignmentHistoryRes,
  ] = await Promise.all([
    supabase.from('profiles').select('*').order('full_name', { ascending: true }),
    supabase.from('client_admin_assignments').select('*').eq('active', true),
    supabase.from('transactions').select('*').order('transaction_date', { ascending: false }),
    supabase.from('documents').select('*').order('created_at', { ascending: false }),
    supabase.from('document_extractions').select('*').order('created_at', { ascending: false }),
    supabase.from('appointments').select('*').order('appointment_date', { ascending: true }),
    supabase.from('notifications').select('*').order('created_at', { ascending: false }),
    supabase
      .from('chat_messages')
      .select('*')
      .eq('user_id', profile.id)
      .order('created_at', { ascending: true }),
    supabase.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(80),
    supabase.from('financial_goals').select('*').order('created_at', { ascending: false }),
    supabase
      .from('bank_statement_imports')
      .select('*')
      .order('transaction_date', { ascending: true })
      .order('line_index', { ascending: true }),
    supabase.from('client_inquiries').select('*').order('created_at', { ascending: false }),
    profile.role === 'superadmin'
      ? supabase.from('assignment_history').select('*').order('changed_at', { ascending: false })
      : Promise.resolve({ data: [] as AssignmentHistoryRecord[], error: null }),
  ]);

  const firstError =
    profilesRes.error ||
    assignmentsRes.error ||
    txRes.error ||
    docsRes.error ||
    extRes.error ||
    aptRes.error ||
    notifRes.error ||
    chatRes.error ||
    auditRes.error;

  if (firstError) {
    throw new Error(firstError.message);
  }

  // Graceful check for optional financial_goals migration so existing 9-table databases keep working
  let goalsTableReady = true;
  let loadedGoals: FinancialGoal[] = [];
  if (goalsRes.error) {
    if (isMissingTableError(goalsRes.error)) {
      goalsTableReady = false;
      loadedGoals = [];
    } else {
      throw new Error(goalsRes.error.message);
    }
  } else {
    loadedGoals = (goalsRes.data ?? []).map((g) => ({
      ...(g as FinancialGoal),
      target_amount: Number(g.target_amount),
      current_amount: Number(g.current_amount),
      tax_year: Number(g.tax_year),
    }));
  }

  // Graceful check for additive bank_statement_imports migration (20261122_bank_statement_import.sql)
  let bankStatementImportReady = true;
  let loadedStatementImports: BankStatementImportRecord[] = [];
  if (statementImportsRes.error) {
    if (isMissingTableError(statementImportsRes.error)) {
      bankStatementImportReady = false;
      loadedStatementImports = [];
    } else {
      throw new Error(statementImportsRes.error.message);
    }
  } else {
    loadedStatementImports = (statementImportsRes.data ?? []).map((imp) => ({
      ...(imp as BankStatementImportRecord),
      amount: Number(imp.amount),
      line_index: Number(imp.line_index),
    }));
  }

  let loadedClientInquiries: ClientInquiry[] = [];
  if (inquiriesRes.error) {
    if (!isMissingTableError(inquiriesRes.error)) {
      throw new Error(inquiriesRes.error.message);
    }
  } else {
    loadedClientInquiries = (inquiriesRes.data ?? []) as ClientInquiry[];
  }

  let loadedAssignmentHistory: AssignmentHistoryRecord[] = [];
  if (assignmentHistoryRes.error) {
    if (!isMissingTableError(assignmentHistoryRes.error)) {
      throw new Error(assignmentHistoryRes.error.message);
    }
  } else {
    loadedAssignmentHistory = (assignmentHistoryRes.data ?? []) as AssignmentHistoryRecord[];
  }

  const loadedProfiles = (profilesRes.data ?? []) as UserProfile[];
  const nameById = new Map(loadedProfiles.map((p) => [p.id, p.full_name || p.email]));

  return {
    profiles: loadedProfiles,
    assignments: (assignmentsRes.data ?? []) as ClientAssignment[],
    transactions: (txRes.data ?? []).map((t) => ({
      ...(t as Transaction),
      amount: Number(t.amount),
    })),
    documents: (docsRes.data ?? []) as FinancialDocument[],
    extractions: (extRes.data ?? []).map((e) => {
      const row = e as Record<string, unknown>;
      return {
        ...(e as DocumentExtraction),
        suggested_amount: e.suggested_amount !== null ? Number(e.suggested_amount) : null,
        suggested_income: e.suggested_income !== null ? Number(e.suggested_income) : null,
        suggested_tax_deducted: e.suggested_tax_deducted !== null ? Number(e.suggested_tax_deducted) : null,
        suggested_subtotal: parseOptionalNonNegativeNumber(row.suggested_subtotal),
        suggested_tax_amount: parseOptionalNonNegativeNumber(row.suggested_tax_amount),
        suggested_tax_breakdown: normalizeTaxBreakdown(row.suggested_tax_breakdown),
        suggested_currency:
          typeof row.suggested_currency === 'string' ? row.suggested_currency.trim().toUpperCase() : null,
        line_items: normalizeLineItems(row.line_items),
        invoice_number: typeof row.invoice_number === 'string' ? row.invoice_number : null,
        customer_name: typeof row.customer_name === 'string' ? row.customer_name : null,
        issue_date: typeof row.issue_date === 'string' ? row.issue_date : null,
        due_date: typeof row.due_date === 'string' ? row.due_date : null,
        payment_status: normalizeInvoicePaymentStatus(row.payment_status),
        amount_paid: parseOptionalNonNegativeNumber(row.amount_paid),
        balance_due: parseOptionalNonNegativeNumber(row.balance_due),
        payment_recorded_at: typeof row.payment_recorded_at === 'string' ? row.payment_recorded_at : null,
        raw_ai_payload:
          row.raw_ai_payload && typeof row.raw_ai_payload === 'object'
            ? (row.raw_ai_payload as Record<string, unknown>)
            : null,
      };
    }),
    appointments: (aptRes.data ?? []).map((a) => ({
      ...(a as Appointment),
      start_time: String(a.start_time).slice(0, 5),
    })),
    notifications: (notifRes.data ?? []) as PortalNotification[],
    chatMessages: (chatRes.data ?? []) as ChatMessage[],
    auditLogs: ((auditRes.data ?? []) as AuditLog[]).map((l) => ({
      ...l,
      actor_name: nameById.get(l.actor_id) ?? 'Account User',
    })),
    financialGoals: loadedGoals,
    goalsTableReady,
    statementImports: loadedStatementImports,
    bankStatementImportReady,
    clientInquiries: loadedClientInquiries,
    assignmentHistory: loadedAssignmentHistory,
  };
}

export async function saveLiveFinancialGoal(
  clientId: string,
  payload: {
    id?: string;
    title: string;
    category: FinancialGoalCategory;
    target_amount: number;
    current_amount: number;
    target_date: string | null;
    tax_year: number;
    notes: string | null;
  },
): Promise<FinancialGoal> {
  if (!supabase) throw new Error('Supabase is not configured.');

  if (payload.id) {
    const { data, error } = await supabase
      .from('financial_goals')
      .update({
        title: payload.title,
        category: payload.category,
        target_amount: payload.target_amount,
        current_amount: payload.current_amount,
        target_date: payload.target_date,
        tax_year: payload.tax_year,
        notes: payload.notes,
      })
      .eq('id', payload.id)
      .select()
      .single();

    if (error || !data) {
      if (isMissingTableError(error)) {
        throw new Error(
          'The public.financial_goals table is not yet installed in Supabase. Apply supabase/migrations/20261120_financial_goals.sql to enable database persistence.',
        );
      }
      throw new Error(error?.message || 'Could not update financial goal.');
    }
    return {
      ...(data as FinancialGoal),
      target_amount: Number(data.target_amount),
      current_amount: Number(data.current_amount),
      tax_year: Number(data.tax_year),
    };
  }

  const { data, error } = await supabase
    .from('financial_goals')
    .insert({
      client_id: clientId,
      title: payload.title,
      category: payload.category,
      target_amount: payload.target_amount,
      current_amount: payload.current_amount,
      target_date: payload.target_date,
      tax_year: payload.tax_year,
      notes: payload.notes,
    })
    .select()
    .single();

  if (error || !data) {
    if (isMissingTableError(error)) {
      throw new Error(
        'The public.financial_goals table is not yet installed in Supabase. Apply supabase/migrations/20261120_financial_goals.sql to enable database persistence.',
      );
    }
    throw new Error(error?.message || 'Could not create financial goal.');
  }

  return {
    ...(data as FinancialGoal),
    target_amount: Number(data.target_amount),
    current_amount: Number(data.current_amount),
    tax_year: Number(data.tax_year),
  };
}

export async function deleteLiveFinancialGoal(goalId: string): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { error } = await supabase.from('financial_goals').delete().eq('id', goalId);
  if (error) {
    if (isMissingTableError(error)) {
      throw new Error('The public.financial_goals table is not yet installed in Supabase.');
    }
    throw new Error(error.message);
  }
}

export async function uploadLiveDocument(
  file: File,
  clientId: string,
  documentType: DocumentType,
  notes: string,
): Promise<FinancialDocument> {
  if (!supabase) throw new Error('Supabase is not configured.');

  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const storagePath = `${clientId}/${Date.now()}_${safeName}`;

  const { error: uploadError } = await supabase.storage
    .from('financial-documents')
    .upload(storagePath, file, {
      contentType: file.type,
      upsert: false,
    });

  if (uploadError) {
    throw new Error(`Storage upload failed: ${uploadError.message}`);
  }

  const { data, error: insertError } = await supabase
    .from('documents')
    .insert({
      client_id: clientId,
      uploaded_by: clientId,
      file_name: file.name,
      storage_path: storagePath,
      mime_type: file.type,
      file_size_bytes: file.size,
      document_type: documentType,
      status: 'Uploaded',
      notes: notes || null,
    })
    .select()
    .single();

  if (insertError || !data) {
    throw new Error(`Document metadata save failed: ${insertError?.message ?? 'Unknown error'}`);
  }

  return data as FinancialDocument;
}

/** Client-side ceiling. The edge function gives Gemini 50 s per call (statements make two calls). */
const EXTRACTION_CLIENT_TIMEOUT_MS = 120_000;
const EXTRACTION_POLL_MS = 4_000;

/** Thrown when extraction did not finish in time; the UI shows a friendly retry message. */
export class ExtractionTimeoutError extends Error {
  constructor() {
    super('Document extraction timed out.');
    this.name = 'ExtractionTimeoutError';
  }
}

export async function invokeDocumentExtraction(params: {
  mode: 'live' | 'demo';
  document: FinancialDocument;
}): Promise<{ extraction: Partial<DocumentExtraction>; source: string }> {
  const { mode, document } = params;

  if (mode === 'live' && supabase) {
    const client = supabase;
    // Two guards so the card can never spin forever:
    // 1. a hard client timeout on the request itself;
    // 2. a watcher on the document row: if the server already moved it out of
    //    'Processing' (Failed or Review Required) but the HTTP response got lost,
    //    stop waiting and let the caller reload from the database.
    const controller = new AbortController();
    const invokePromise = client.functions.invoke('extract-document', {
      body: { documentId: document.id },
      signal: controller.signal,
      timeout: EXTRACTION_CLIENT_TIMEOUT_MS,
    });

    let stopWatching = false;
    const watchPromise = (async (): Promise<'Failed' | 'done' | null> => {
      let sawProcessing = false;
      while (!stopWatching) {
        await new Promise((r) => setTimeout(r, EXTRACTION_POLL_MS));
        if (stopWatching) return null;
        const { data: row } = await client.from('documents').select('status').eq('id', document.id).maybeSingle();
        const status = row?.status as string | undefined;
        if (status === 'Processing') sawProcessing = true;
        else if (sawProcessing && status) return status === 'Failed' ? 'Failed' : 'done';
      }
      return null;
    })();

    const outcome = await Promise.race([
      invokePromise.then((r) => ({ kind: 'response' as const, ...r })),
      watchPromise.then((w) => ({ kind: 'watch' as const, status: w })),
    ]).finally(() => {
      stopWatching = true;
    });

    let response: Awaited<typeof invokePromise>;
    if (outcome.kind === 'watch') {
      // The row changed but the response hasn't arrived. Give the real response a short grace
      // period so specific errors (rate limit, bad file) still reach the user.
      const late = await Promise.race([
        invokePromise,
        new Promise<null>((r) => setTimeout(() => r(null), 3_000)),
      ]);
      if (!late) {
        controller.abort();
        if (outcome.status === 'Failed') throw new ExtractionTimeoutError();
        return { extraction: {}, source: 'Supabase Edge Function (extract-document)' };
      }
      response = late;
    } else {
      response = outcome;
    }

    const { data, error } = response;
    if (error) {
      const name = (error as { name?: string }).name ?? '';
      if (/abort|timeout/i.test(name) || /abort|timed? ?out/i.test(error.message)) {
        throw new ExtractionTimeoutError();
      }
      throw new Error(
        `Supabase Edge Function (extract-document) failed: ${error.message}. Ensure the Edge Function is deployed and GEMINI_API_KEY is set in Supabase secrets.`,
      );
    }
    if (data?.error) {
      throw new Error(data.error);
    }
    return {
      extraction: data.extraction as Partial<DocumentExtraction>,
      source: 'Supabase Edge Function (extract-document)',
    };
  }

  // Demo Mode: Call real server-side Gemini endpoint (/api/ai/extract-document)
  let response: Response;
  try {
    response = await fetch('/api/ai/extract-document', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(EXTRACTION_CLIENT_TIMEOUT_MS),
      body: JSON.stringify({
        fileName: document.file_name,
        mimeType: document.mime_type,
        documentType: document.document_type,
        base64Data: document.demo_base64,
        textContent: document.demo_preview_text,
      }),
    });
  } catch (err) {
    if (err instanceof DOMException && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
      throw new ExtractionTimeoutError();
    }
    throw err;
  }

  const payload = await response.json();
  if (!response.ok) {
    throw new Error(payload.error || 'Gemini document extraction failed.');
  }

  return {
    extraction: payload.extraction as Partial<DocumentExtraction>,
    source: `Gemini Server Route (${payload.model || 'gemini-4-hydrogen'})`,
  };
}

export async function invokeTaxAssistant(params: {
  mode: 'live' | 'demo';
  message: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  language?: string;
  userSummary: {
    province: string;
    taxYear: number;
    period: string;
    customStart?: string;
    customEnd?: string;
    periodLabel: string;
    verifiedIncome: number;
    verifiedExpenses: number;
    totalIncome: number;
    totalExpenses: number;
    incomeMinusExpenses: number;
    totalDeductionsCredits: number;
    transactionCount: number;
    topCategories: Array<{ category: string; total: number }>;
  };
}): Promise<{
  reply: string;
  citations: CraReference[];
  source: string;
  contextSummary?: {
    totalIncome: number;
    totalExpenses: number;
    incomeMinusExpenses?: number;
    verifiedIncome: number;
    verifiedExpenses: number;
    transactionCount: number;
  };
}> {
  if (params.mode === 'live' && supabase) {
    const { data, error } = await supabase.functions.invoke('tax-assistant', {
      body: {
        message: params.message,
        taxYear: params.userSummary.taxYear,
        period: params.userSummary.period,
        customStart: params.userSummary.customStart,
        customEnd: params.userSummary.customEnd,
        language: params.language,
      },
    });
    if (error) {
      throw new Error(
        `Supabase Edge Function (tax-assistant) failed: ${error.message}. Ensure the Edge Function is deployed with GEMINI_API_KEY configured.`,
      );
    }
    if (data?.error) throw new Error(data.error);
    return {
      reply: data.reply,
      citations: data.citations ?? [],
      source: 'Supabase Edge Function (tax-assistant)',
      contextSummary: data.contextSummary,
    };
  }

  const response = await fetch('/api/ai/tax-assistant', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: params.message,
      history: params.history,
      language: params.language,
      userSummary: params.userSummary,
    }),
  });

  const payload = await response.json();
  if (!response.ok) {
    throw new Error(payload.error || 'Tax assistant request failed.');
  }

  return {
    reply: payload.reply,
    citations: payload.citations ?? [],
    source: `Gemini Server Route (${payload.model || 'gemini-4-hydrogen'})`,
    contextSummary: payload.contextSummary,
  };
}

export async function invokeNotificationEmail(params: {
  mode: 'live' | 'demo';
  clientId: string;
  eventType: 'advisor_assigned' | 'appointment_updated' | 'missing_document_request';
  appointmentId?: string;
}): Promise<EmailSendResult> {
  if (params.mode === 'live' && supabase) {
    const body: Record<string, unknown> = {
      eventType: params.eventType,
    };
    if (params.eventType === 'advisor_assigned' || params.eventType === 'missing_document_request') {
      body.clientId = params.clientId;
    } else if (params.eventType === 'appointment_updated') {
      body.appointmentId = params.appointmentId;
    }

    const { data, error } = await supabase.functions.invoke('send-notification-email', {
      body,
    });

    if (error) {
      let parsedMessage = error.message;
      let statusFromBody: EmailDeliveryStatus = 'failed';
      try {
        const ctx = (error as { context?: Response }).context;
        if (ctx && typeof ctx.json === 'function') {
          const errJson = (await ctx.json()) as {
            message?: string;
            error?: string;
            emailStatus?: EmailDeliveryStatus;
            configured?: boolean;
          };
          parsedMessage = errJson.message || errJson.error || parsedMessage;
          if (errJson.emailStatus) statusFromBody = errJson.emailStatus;
          else if (errJson.configured === false) statusFromBody = 'not_configured';
        }
      } catch {
        // Use fallback message
      }
      return {
        configured: statusFromBody !== 'not_configured',
        delivered: false,
        emailStatus: statusFromBody,
        message: parsedMessage || 'Email notification could not be sent.',
      };
    }

    const emailStatus: EmailDeliveryStatus =
      data?.emailStatus ?? (data?.delivered ? 'sent' : data?.configured ? 'failed' : 'not_configured');
    return {
      configured: Boolean(data?.configured),
      delivered: Boolean(data?.delivered),
      emailStatus,
      message: data?.message || 'Email workflow completed.',
    };
  }

  return {
    configured: false,
    delivered: false,
    emailStatus: 'not_configured',
    message: 'Demo Mode: saved locally without sending an external email.',
  };
}

export async function invokeInquiryNotificationEmail(params: {
  mode: 'live' | 'demo';
  eventType: 'client_inquiry' | 'inquiry_answered';
  inquiryId: string;
}): Promise<{
  configured: boolean;
  delivered: boolean;
  emailStatus: 'sent' | 'not_configured' | 'failed';
  message: string;
}> {
  if (params.mode === 'live' && supabase) {
    // Strictly pass ONLY eventType and inquiryId — never a browser-supplied recipient email
    const { data, error } = await supabase.functions.invoke('send-notification-email', {
      body: {
        eventType: params.eventType,
        inquiryId: params.inquiryId,
      },
    });
    if (error) {
      let parsedMessage = error.message;
      let statusFromBody: 'sent' | 'not_configured' | 'failed' = 'failed';
      try {
        const ctx = (error as { context?: Response }).context;
        if (ctx && typeof ctx.json === 'function') {
          const errJson = (await ctx.json()) as {
            message?: string;
            error?: string;
            emailStatus?: string;
            configured?: boolean;
          };
          parsedMessage = errJson.message || errJson.error || parsedMessage;
          if (errJson.emailStatus === 'not_configured' || errJson.configured === false) {
            statusFromBody = 'not_configured';
          } else {
            statusFromBody = 'failed';
          }
        }
      } catch {
        // Keep failed status
      }
      return {
        configured: statusFromBody !== 'not_configured',
        delivered: false,
        emailStatus: statusFromBody,
        message: parsedMessage || 'Email notification could not be delivered.',
      };
    }

    const emailStatus: 'sent' | 'not_configured' | 'failed' =
      data?.delivered === true || data?.emailStatus === 'sent'
        ? 'sent'
        : data?.configured === false || data?.emailStatus === 'not_configured'
          ? 'not_configured'
          : 'failed';

    return {
      configured: Boolean(data?.configured),
      delivered: emailStatus === 'sent',
      emailStatus,
      message: data?.message || 'Inquiry email notification processed.',
    };
  }

  return {
    configured: false,
    delivered: false,
    emailStatus: 'not_configured',
    message: 'Demo Mode: saved locally without sending an external email.',
  };
}

export async function submitLiveClientInquiry(params: {
  subject: string;
  message: string;
}): Promise<ClientInquiry> {
  if (!supabase) throw new Error('Supabase client is not configured.');

  const { data: sessionData, error: sessionErr } = await supabase.auth.getSession();
  const accessToken = sessionData.session?.access_token;
  if (sessionErr || !accessToken) {
    throw new Error('Your session has expired. Please sign in again.');
  }

  const response = await fetch('/api/client-inquiries', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({
      subject: params.subject,
      message: params.message,
    }),
  });

  const payload = (await response.json().catch(() => ({}))) as {
    inquiry?: ClientInquiry;
    error?: string;
  };

  if (!response.ok) {
    throw new Error(payload.error || 'Unable to submit inquiry.');
  }

  if (!payload.inquiry || typeof payload.inquiry !== 'object') {
    throw new Error('Inquiry was submitted but no record was returned.');
  }

  return payload.inquiry;
}

export async function answerLiveClientInquiry(params: {
  inquiryId: string;
  reply: string;
  status: 'answered' | 'closed';
}): Promise<ClientInquiry | null> {
  if (!supabase) throw new Error('Supabase client is not configured.');
  const { data, error } = await supabase.rpc('answer_client_inquiry', {
    p_inquiry_id: params.inquiryId,
    p_reply: params.reply,
    p_status: params.status,
  });
  if (error) {
    throw new Error(error.message || 'Unable to save inquiry response.');
  }
  const row = Array.isArray(data) ? data[0] : data;
  return row && typeof row === 'object' ? (row as ClientInquiry) : null;
}

export async function setLiveClientInquiryEmailStatus(params: {
  inquiryId: string;
  status: 'sent' | 'not_configured' | 'failed';
}): Promise<void> {
  if (!supabase) throw new Error('Supabase client is not configured.');
  const { error } = await supabase.rpc('set_client_inquiry_email_status', {
    p_inquiry_id: params.inquiryId,
    p_status: params.status,
  });
  if (error) {
    console.error('[client_inquiries] set_client_inquiry_email_status failed:', error.message);
  }
}

function assertSafeStoragePath(storagePath: string): string {
  const trimmed = storagePath.trim();
  if (!trimmed || trimmed.includes('..') || trimmed.includes('\\') || trimmed.startsWith('/')) {
    throw new Error('Invalid private storage path.');
  }
  return trimmed;
}

export async function getSignedDocumentUrl(storagePath: string): Promise<string | null> {
  if (!supabase) {
    throw new Error('Supabase client is not configured.');
  }
  const safePath = assertSafeStoragePath(storagePath);
  const { data, error } = await supabase.storage
    .from('financial-documents')
    .createSignedUrl(safePath, 300);
  if (error || !data?.signedUrl) {
    throw new Error(
      error?.message || 'Unable to generate a private signed link. Verify document ownership permissions.',
    );
  }
  return data.signedUrl;
}

export async function downloadLiveDocumentBlob(storagePath: string): Promise<Blob> {
  if (!supabase) {
    throw new Error('Supabase client is not configured.');
  }
  const safePath = assertSafeStoragePath(storagePath);
  const { data, error } = await supabase.storage
    .from('financial-documents')
    .download(safePath);
  if (error || !data) {
    throw new Error(
      error?.message || 'Unable to download document from private storage. Verify ownership permissions.',
    );
  }
  return data;
}

export interface BankStatementImportItemPayload {
  line_index: number;
  line_fingerprint: string;
  date: string;
  description: string;
  direction: BankStatementDirection;
  transaction_type: TransactionType;
  amount: number;
  category: string;
}

export interface ImportBankStatementResult {
  document_id: string;
  extraction_id: string;
  imported_count: number;
  total_deposits?: number;
  total_withdrawals?: number;
  transaction_ids: string[];
  status: 'Client Confirmed' | 'Confirmed';
  idempotent_replay: boolean;
}

export async function importLiveBankStatementTransactions(params: {
  documentId: string;
  batchIdempotencyKey: string;
  statementMetadata: Partial<BankStatementMetadata>;
  selectedItems: BankStatementImportItemPayload[];
}): Promise<ImportBankStatementResult> {
  if (!supabase) {
    throw new Error('Supabase client is not configured.');
  }

  const { data, error } = await supabase.rpc('import_bank_statement_transactions', {
    p_document_id: params.documentId,
    p_batch_idempotency_key: params.batchIdempotencyKey,
    p_statement_metadata: params.statementMetadata,
    p_selected_items: params.selectedItems,
  });

  if (error) {
    const code = (error as { code?: string }).code ?? '';
    const msg = error.message ?? 'Unable to import bank statement transactions.';
    if (
      code === '42883' ||
      code === 'PGRST202' ||
      msg.toLowerCase().includes('import_bank_statement_transactions')
    ) {
      throw new Error(
        'Safe bank statement bulk import is not enabled on the Supabase backend yet. Apply supabase/migrations/20261122_bank_statement_import.sql in Supabase SQL Editor first.',
      );
    }
    throw new Error(msg);
  }

  return data as ImportBankStatementResult;
}

export interface VerifyBankStatementResult {
  document_id: string;
  status: 'Confirmed';
  total_imported_count: number;
  newly_verified_count: number;
  transaction_ids: string[];
}

export async function verifyLiveBankStatementTransactions(params: {
  documentId: string;
  clientId: string;
  fileName: string;
  adminId: string;
}): Promise<VerifyBankStatementResult> {
  if (!supabase) {
    throw new Error('Supabase client is not configured.');
  }

  // Primary path: atomic server-side SECURITY DEFINER RPC
  const { data: rpcData, error: rpcError } = await supabase.rpc('verify_bank_statement_transactions', {
    p_document_id: params.documentId,
  });

  if (!rpcError && rpcData) {
    return rpcData as VerifyBankStatementResult;
  }

  const rpcCode = (rpcError as { code?: string } | null)?.code ?? '';
  const rpcMsg = (rpcError?.message ?? '').toLowerCase();
  const isMissingRpc =
    rpcCode === '42883' ||
    rpcCode === 'PGRST202' ||
    rpcMsg.includes('verify_bank_statement_transactions') ||
    rpcMsg.includes('could not find the function');

  if (!isMissingRpc) {
    throw new Error(rpcError?.message || 'Unable to verify imported bank statement transactions.');
  }

  // Fallback when 20261128_admin_verify_bank_statement.sql has not been applied yet:
  // Execute the same strict RLS-enforced assigned-admin updates without touching transaction amounts.
  const { data: importsData, error: importsErr } = await supabase
    .from('bank_statement_imports')
    .select('transaction_id')
    .eq('document_id', params.documentId)
    .eq('client_id', params.clientId);

  if (importsErr) {
    throw new Error(importsErr.message || 'Unable to load imported bank statement lines.');
  }

  const importedTxIds = Array.from(
    new Set(
      (importsData ?? [])
        .map((row) => (row as { transaction_id?: string }).transaction_id)
        .filter((id): id is string => typeof id === 'string' && id.length > 0),
    ),
  );

  if (importedTxIds.length === 0) {
    throw new Error(
      'No imported bank statement transactions were found for this document. Wait for the client to import transactions first.',
    );
  }

  // Confirm existing linked transactions before updating (only verify status, never modify amounts)
  const { data: existingTxs, error: existingTxErr } = await supabase
    .from('transactions')
    .select('id, status')
    .in('id', importedTxIds)
    .eq('client_id', params.clientId);

  if (existingTxErr) {
    throw new Error(existingTxErr.message || 'Unable to read linked statement transactions.');
  }

  const validRows = (existingTxs ?? []) as Array<{ id: string; status: string }>;
  if (validRows.length === 0) {
    throw new Error('No linked ledger transactions were found for this bank statement.');
  }

  const unverifiedIds = validRows.filter((row) => row.status !== 'verified').map((row) => row.id);
  const verifiedAt = new Date().toISOString();

  if (unverifiedIds.length > 0) {
    const { error: verifyTxErr } = await supabase
      .from('transactions')
      .update({
        status: 'verified',
        verified_by: params.adminId,
        verified_at: verifiedAt,
      })
      .in('id', unverifiedIds)
      .eq('client_id', params.clientId);

    if (verifyTxErr) {
      throw new Error(verifyTxErr.message || 'Failed to mark imported transactions as verified.');
    }
  }

  // Mark extraction reviewed BEFORE setting document status = Confirmed
  const { data: extRow, error: extFetchErr } = await supabase
    .from('document_extractions')
    .select('id, reviewed_at')
    .eq('document_id', params.documentId)
    .eq('client_id', params.clientId)
    .maybeSingle();

  if (extFetchErr) {
    throw new Error(extFetchErr.message || 'Unable to load statement extraction record.');
  }

  if (extRow && !extRow.reviewed_at) {
    const { error: extUpdateErr } = await supabase
      .from('document_extractions')
      .update({
        reviewed_by: params.adminId,
        reviewed_at: verifiedAt,
      })
      .eq('id', extRow.id);

    if (extUpdateErr) {
      throw new Error(extUpdateErr.message || 'Failed to mark statement extraction as reviewed.');
    }
  }

  const { error: docUpdateErr } = await supabase
    .from('documents')
    .update({ status: 'Confirmed' })
    .eq('id', params.documentId)
    .eq('client_id', params.clientId);

  if (docUpdateErr) {
    throw new Error(docUpdateErr.message || 'Failed to mark bank statement document as Confirmed.');
  }

  const validTxIds = validRows.map((row) => row.id);

  const { error: auditErr } = await supabase.from('audit_logs').insert({
    actor_id: params.adminId,
    target_client_id: params.clientId,
    action: 'admin_verified_bank_statement',
    entity_type: 'document',
    entity_id: params.documentId,
    metadata: {
      document_id: params.documentId,
      file_name: params.fileName,
      total_imported_count: validTxIds.length,
      newly_verified_count: unverifiedIds.length,
      transaction_ids: validTxIds,
    },
  });

  if (auditErr) {
    throw new Error(auditErr.message || 'Transactions were verified, but writing the audit log failed.');
  }

  return {
    document_id: params.documentId,
    status: 'Confirmed',
    total_imported_count: validTxIds.length,
    newly_verified_count: unverifiedIds.length,
    transaction_ids: validTxIds,
  };
}

export async function fetchLiveSuperadminDirectory(): Promise<{
  profiles: UserProfile[];
  assignmentHistory: AssignmentHistoryRecord[];
}> {
  if (!supabase) {
    throw new Error('Supabase client is not configured.');
  }

  const [profilesRes, historyRes] = await Promise.all([
    supabase.from('profiles').select('*').order('full_name', { ascending: true }),
    supabase.from('assignment_history').select('*').order('changed_at', { ascending: false }),
  ]);

  if (profilesRes.error) {
    throw new Error(profilesRes.error.message);
  }
  if (historyRes.error && !isMissingTableError(historyRes.error)) {
    throw new Error(historyRes.error.message);
  }

  return {
    profiles: (profilesRes.data ?? []) as UserProfile[],
    assignmentHistory: (historyRes.data ?? []) as AssignmentHistoryRecord[],
  };
}

export async function assignClientRpc(clientId: string, adminId: string): Promise<void> {
  if (!supabase) {
    throw new Error('Supabase client is not configured.');
  }
  const { error } = await supabase.rpc('assign_client', {
    client_id: clientId,
    admin_id: adminId,
  });
  if (error) {
    throw new Error(error.message || 'Failed to assign client.');
  }
}

export async function setUserRoleRpc(userId: string, role: 'client' | 'admin'): Promise<void> {
  if (!supabase) {
    throw new Error('Supabase client is not configured.');
  }
  const { error } = await supabase.rpc('set_user_role', {
    user_id: userId,
    role,
  });
  if (error) {
    throw new Error(error.message || 'Failed to update user role.');
  }
}

export interface LearnTipItem {
  id: string;
  title: string;
  body: string;
  referenceId: string;
  referenceTitle: string;
  referenceUrl: string;
}

export async function fetchLearnTips(params: {
  province: string;
  taxYear: number;
  incomeTypes: string[];
  missingChecklistDocs: string[];
  upcomingDeadlines: Array<{ label: string; date: string; detail?: string }>;
  language?: string;
}): Promise<LearnTipItem[]> {
  const response = await fetch('/api/ai/learn-tips', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });

  const payload = (await response.json().catch(() => ({}))) as {
    tips?: LearnTipItem[];
    error?: string;
  };

  if (!response.ok || !Array.isArray(payload.tips) || payload.tips.length === 0) {
    throw new Error(payload.error || 'Unable to generate personalized tips.');
  }

  return payload.tips.slice(0, 3);
}

