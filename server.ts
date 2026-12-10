import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { createClient } from '@supabase/supabase-js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolveServerPort(): number {
  const portFlagIndex = process.argv.findIndex((arg) => arg === '--port' || arg === '-p');
  if (portFlagIndex !== -1 && process.argv[portFlagIndex + 1]) {
    const parsed = Number(process.argv[portFlagIndex + 1]);
    if (Number.isInteger(parsed) && parsed > 0) return parsed;
  }
  const eqPortArg = process.argv.find((arg) => arg.startsWith('--port='));
  if (eqPortArg) {
    const parsed = Number(eqPortArg.slice('--port='.length));
    if (Number.isInteger(parsed) && parsed > 0) return parsed;
  }
  const envPort = Number(process.env.PORT);
  if (process.env.NODE_ENV === 'production') {
    return Number.isInteger(envPort) && envPort > 0 ? envPort : 3000;
  }
  // In development, always use port 3000 rather than a container-level proxy PORT (e.g. 8080)
  return envPort === 3000 ? 3000 : 3000;
}

const PORT = resolveServerPort();
const GEMINI_FREE_MODEL = 'gemini-4-hydrogen';

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const CURATED_CRA_REFERENCES = [
  {
    id: 'cra-t4',
    title: 'T4 Statement of Remuneration Paid',
    taxYear: '2025 / 2026',
    url: 'https://www.canada.ca/en/revenue-agency/services/tax/individuals/topics/about-your-tax-return/tax-return/completing-a-tax-return/tax-slips/understand-your-tax-slips/t4-slips/t4-statement-remuneration-paid.html',
    urlFr: 'https://www.canada.ca/fr/agence-revenu/services/impot/particuliers/sujets/tout-votre-declaration-revenus/declaration-revenus/remplir-declaration-revenus/feuillets-impot/comprendre-feuillets-impot/feuillets-t4/t4-etat-remuneration-versee.html',
    summary:
      'Box 14 reports employment income; Box 22 reports income tax deducted; Boxes 16/16A report CPP/CPP2 contributions; Box 18 reports EI premiums.',
  },
  {
    id: 'cra-business-expenses',
    title: 'Business Expenses (Form T2125)',
    taxYear: '2025 / 2026',
    url: 'https://www.canada.ca/en/revenue-agency/services/tax/businesses/topics/sole-proprietorships-partnerships/business-expenses.html',
    urlFr: 'https://www.canada.ca/fr/agence-revenu/services/impot/entreprises/sujets/entreprise-individuelle-associes/depenses-entreprise.html',
    summary:
      'Reasonable current expenses incurred to earn business income may be deductible when supported by receipts, invoices, and proper records kept for at least 6 years.',
  },
  {
    id: 'cra-meals-entertainment',
    title: 'Meals and Entertainment (allowable part only)',
    taxYear: '2025 / 2026',
    url: 'https://www.canada.ca/en/revenue-agency/services/tax/businesses/topics/sole-proprietorships-partnerships/business-expenses.html#mealsandentertainmentallowablepartonly',
    urlFr: 'https://www.canada.ca/fr/agence-revenu/services/impot/entreprises/sujets/entreprise-individuelle-associes/depenses-entreprise.html#repas',
    summary:
      'Generally only 50% of the lesser of the amount spent or a reasonable amount for business meals, beverages, and entertainment is deductible; keep receipts and note the business purpose.',
  },
  {
    id: 'cra-rrsp',
    title: 'RRSP Contribution & Deduction Rules',
    taxYear: '2025 / 2026',
    url: 'https://www.canada.ca/en/revenue-agency/services/tax/individuals/topics/rrsps-related-plans/registered-retirement-savings-plan-rrsp.html',
    urlFr: 'https://www.canada.ca/fr/agence-revenu/services/impot/particuliers/sujets/regimes-epargne-retraite-rer/regime-enregistrement-epargne-retraite-reer.html',
    summary:
      'Annual RRSP deduction room is generally 18% of prior-year earned income up to the CRA annual limit, plus unused deduction room shown on your latest Notice of Assessment.',
  },
  {
    id: 'cra-tfsa',
    title: 'Tax-Free Savings Account (TFSA)',
    taxYear: '2025 / 2026',
    url: 'https://www.canada.ca/en/revenue-agency/services/tax/individuals/topics/tax-free-savings-account.html',
    urlFr: 'https://www.canada.ca/fr/agence-revenu/services/impot/particuliers/sujets/compte-epargne-libre-impot.html',
    summary:
      'TFSA contributions are not tax-deductible, but investment income and withdrawals are generally tax-free and do not affect federal income-tested benefits.',
  },
  {
    id: 'cra-home-office',
    title: 'Workspace-in-the-Home Expenses (Form T2200)',
    taxYear: '2025 / 2026',
    url: 'https://www.canada.ca/en/revenue-agency/services/tax/individuals/topics/about-your-tax-return/tax-return/completing-a-tax-return/deductions-credits-expenses/line-22900-other-employment-expenses/work-space-home-expenses.html',
    urlFr: 'https://www.canada.ca/fr/agence-revenu/services/impot/particuliers/sujets/tout-votre-declaration-revenus/declaration-revenus/remplir-declaration-revenus/deductions-credits-depenses/ligne-22900-autres-frais-emploi/frais-bureau-domicile.html',
    summary:
      'Eligible employees using the detailed method require an employer-signed Form T2200 and must prorate eligible home workspace costs reasonably.',
  },
  {
    id: 'cra-medical',
    title: 'Eligible Medical Expenses (Lines 33099 / 33199)',
    taxYear: '2025 / 2026',
    url: 'https://www.canada.ca/en/revenue-agency/services/tax/individuals/topics/about-your-tax-return/tax-return/completing-a-tax-return/deductions-credits-expenses/lines-33099-33199-eligible-medical-expenses-you-claim-on-your-tax-return.html',
    urlFr: 'https://www.canada.ca/fr/agence-revenu/services/impot/particuliers/sujets/tout-votre-declaration-revenus/declaration-revenus/remplir-declaration-revenus/deductions-credits-depenses/lignes-33099-33199-frais-medicals-admissibles.html',
    summary:
      'You can claim eligible out-of-pocket medical expenses paid in any 12-month period ending in the tax year that exceed the lesser of 3% of net income or the CRA threshold.',
  },
  {
    id: 'cra-gst-hst',
    title: 'When to Register for and Charge GST/HST',
    taxYear: '2025 / 2026',
    url: 'https://www.canada.ca/en/revenue-agency/services/tax/businesses/topics/gst-hst-businesses/when-register-charge.html',
    urlFr: 'https://www.canada.ca/fr/agence-revenu/services/impot/entreprises/sujets/tps-tvh-entreprises/inscrire-facturer.html',
    summary:
      'Businesses with $30,000 or less in taxable revenues over four consecutive calendar quarters generally qualify as small suppliers and do not have to register for GST/HST.',
  },
  {
    id: 'cra-deadlines',
    title: 'Important Dates for Canadian Individuals',
    taxYear: '2025 / 2026',
    url: 'https://www.canada.ca/en/revenue-agency/services/tax/individuals/topics/important-dates-individuals.html',
    urlFr: 'https://www.canada.ca/fr/agence-revenu/services/impot/particuliers/sujets/dates-importantes-particuliers.html',
    summary:
      'Most individual T1 returns are due April 30. Self-employed individuals and their spouses have until June 15 to file, though any balance owing is still due April 30.',
  },
];

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  // 1. Honest runtime integration status (never exposes keys)
  app.get('/api/health', (_req, res) => {
    const geminiConfigured = Boolean(
      process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY',
    );
    const resendConfigured = Boolean(
      process.env.RESEND_API_KEY && !process.env.RESEND_API_KEY.startsWith('re_YOUR_'),
    );
    const supabaseConfigured = Boolean(
      process.env.VITE_SUPABASE_URL &&
        process.env.VITE_SUPABASE_ANON_KEY &&
        !process.env.VITE_SUPABASE_URL.includes('YOUR_PROJECT_REF'),
    );

    res.json({
      geminiConfigured,
      resendConfigured,
      supabaseConfigured,
      geminiModel: GEMINI_FREE_MODEL,
    });
  });

  // 2. Server-side Gemini Document Extraction endpoint (used in Demo Mode preview when Edge Function isn't deployed yet)
  app.post('/api/ai/extract-document', async (req, res) => {
    try {
      const ai = getGeminiClient();
      if (!ai) {
        return res.status(503).json({
          error:
            'GEMINI_API_KEY is not configured on the server. Configure it in Settings > Secrets or deploy the extract-document Supabase Edge Function.',
        });
      }

      const { fileName, mimeType, documentType, base64Data, textContent } = req.body as {
        fileName?: string;
        mimeType?: string;
        documentType?: string;
        base64Data?: string;
        textContent?: string;
      };

      if (!fileName || (!base64Data && !textContent)) {
        return res.status(400).json({ error: 'fileName and either base64Data or textContent are required.' });
      }

      const isT4 = documentType === 't4';
      const isInvoice = documentType === 'invoice';
      const isStatementByHint =
        documentType === 'statement' ||
        ((!documentType || documentType === 'other' || documentType === 'receipt') &&
          /\b(bank[\s_-]*statement|statement|chequing|checking|savings[\s_-]*account|account[\s_-]*activity|estatement|e-statement|visa[\s_-]*statement|mastercard[\s_-]*statement|amex[\s_-]*statement)\b/i.test(
            fileName,
          ));

      const baseParts: Array<{ inlineData: { mimeType: string; data: string } } | { text: string }> = [];
      if (base64Data && mimeType) {
        baseParts.push({
          inlineData: {
            mimeType,
            data: base64Data,
          },
        });
      }
      if (textContent) {
        baseParts.push({ text: `Document text contents:\n${textContent}` });
      }

      const runBankStatementExtraction = async () => {
        const statementInstruction = `You are a Canadian bank and credit card statement extraction engine for PennyWise Pro.
Inspect the uploaded statement (${fileName}) and extract:
1. Statement summary balances separately: statement_institution, account_name, account_last4 (last 4 digits only), statement_period_start (YYYY-MM-DD), statement_period_end (YYYY-MM-DD), currency (3-letter ISO code), opening_balance, closing_balance, total_deposits, total_withdrawals.
2. Every individual posted transaction line into transactions[] with: date (YYYY-MM-DD or null), description, deposit (positive number if credit/money in, else null), withdrawal (positive number if debit/money out, else null), amount (positive magnitude), direction ("credit" or "debit"), category, currency, uncertain_fields.
CRITICAL RULES:
- NEVER include opening balance, closing balance, previous balance, ending balance, balance forward, page subtotals, or total deposits/withdrawals lines inside transactions[].
- NEVER invent missing values; use null and list the field in uncertain_fields.
- Choose category strictly from:
  Income (credit): Employment Income, Freelance / Consulting, Investment Income, Rental Income, Other Income.
  Expense (debit): Home Office & Utilities, Software & Subscriptions, Office Supplies, Professional Fees, Meals & Client Meetings, Travel & Transit, Equipment & Hardware, Medical Expenses, Insurance & Licensing, Other Expense.
  Deductions & credits (debit): RRSP Contributions, Charitable Donations.`;

        const stmtResponse = await ai.models.generateContent({
          model: GEMINI_FREE_MODEL,
          contents: { parts: [...baseParts, { text: statementInstruction }] },
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                statement_institution: { type: Type.STRING, nullable: true },
                account_name: { type: Type.STRING, nullable: true },
                account_last4: { type: Type.STRING, nullable: true },
                statement_period_start: { type: Type.STRING, nullable: true },
                statement_period_end: { type: Type.STRING, nullable: true },
                currency: { type: Type.STRING, nullable: true },
                opening_balance: { type: Type.NUMBER, nullable: true },
                closing_balance: { type: Type.NUMBER, nullable: true },
                total_deposits: { type: Type.NUMBER, nullable: true },
                total_withdrawals: { type: Type.NUMBER, nullable: true },
                transactions: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      date: { type: Type.STRING, nullable: true },
                      description: { type: Type.STRING, nullable: true },
                      deposit: { type: Type.NUMBER, nullable: true },
                      withdrawal: { type: Type.NUMBER, nullable: true },
                      amount: { type: Type.NUMBER, nullable: true },
                      direction: { type: Type.STRING, nullable: true },
                      category: { type: Type.STRING, nullable: true },
                      currency: { type: Type.STRING, nullable: true },
                      uncertain_fields: { type: Type.ARRAY, items: { type: Type.STRING } },
                    },
                    required: [
                      'date',
                      'description',
                      'deposit',
                      'withdrawal',
                      'amount',
                      'direction',
                      'category',
                      'currency',
                      'uncertain_fields',
                    ],
                  },
                },
                summary_note: { type: Type.STRING },
              },
              required: [
                'statement_institution',
                'opening_balance',
                'closing_balance',
                'total_deposits',
                'total_withdrawals',
                'transactions',
                'summary_note',
              ],
            },
          },
        });

        const parsedStmt = JSON.parse((stmtResponse.text ?? '{}').trim());
        const round2 = (n: number) => Math.round(n * 100) / 100;
        const toNum = (v: unknown): number | null =>
          typeof v === 'number' && Number.isFinite(v) ? round2(v) : null;
        const toPos = (v: unknown): number | null =>
          typeof v === 'number' && Number.isFinite(v) && v > 0 ? round2(v) : null;
        const toDate = (v: unknown): string | null =>
          typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.trim()) ? v.trim() : null;
        const isBalRow = (d: string) =>
          /\b(opening\s+balance|closing\s+balance|previous\s+balance|ending\s+balance|new\s+balance|beginning\s+balance|balance\s+(brought|carried)?\s*forward|statement\s+balance|total\s+(deposits|withdrawals|credits|debits))\b/i.test(
            d,
          );

        const currency =
          typeof parsedStmt.currency === 'string' && /^[A-Z]{3}$/i.test(parsedStmt.currency.trim())
            ? parsedStmt.currency.trim().toUpperCase()
            : 'CAD';

        const rawList = Array.isArray(parsedStmt.transactions) ? parsedStmt.transactions : [];
        const cleanTxs: Array<Record<string, unknown>> = [];
        let depositsSum = 0;
        let withdrawalsSum = 0;

        for (let i = 0; i < Math.min(rawList.length, 250); i++) {
          const item = rawList[i] as Record<string, unknown>;
          const desc = typeof item?.description === 'string' ? item.description.trim() : '';
          if (!desc || isBalRow(desc)) continue;

          const dep = toPos(item?.deposit);
          const wdr = toPos(item?.withdrawal);
          let dir: 'credit' | 'debit' | null =
            item?.direction === 'credit' || item?.direction === 'debit' ? item.direction : null;
          if (!dir) {
            if (dep !== null && wdr === null) dir = 'credit';
            else if (wdr !== null && dep === null) dir = 'debit';
          }
          const amt = dep ?? wdr ?? toPos(item?.amount);
          const finalDep = dir === 'credit' ? (dep ?? amt) : null;
          const finalWdr = dir === 'debit' ? (wdr ?? amt) : null;
          const txType = dir === 'credit' ? 'income' : dir === 'debit' ? 'expense' : null;
          if (finalDep) depositsSum += finalDep;
          if (finalWdr) withdrawalsSum += finalWdr;

          cleanTxs.push({
            item_index: cleanTxs.length,
            line_index: cleanTxs.length,
            date: toDate(item?.date),
            description: desc,
            deposit: finalDep,
            withdrawal: finalWdr,
            amount: amt,
            direction: dir,
            transaction_type: txType,
            category: typeof item?.category === 'string' ? item.category.trim() : null,
            currency,
            uncertain_fields: Array.isArray(item?.uncertain_fields) ? item.uncertain_fields : [],
          });
        }

        const totalDeposits = toNum(parsedStmt.total_deposits) ?? (cleanTxs.length > 0 ? round2(depositsSum) : null);
        const totalWithdrawals =
          toNum(parsedStmt.total_withdrawals) ?? (cleanTxs.length > 0 ? round2(withdrawalsSum) : null);

        const institution =
          typeof parsedStmt.statement_institution === 'string' && parsedStmt.statement_institution.trim()
            ? parsedStmt.statement_institution.trim()
            : null;
        const periodStart = toDate(parsedStmt.statement_period_start);
        const periodEnd = toDate(parsedStmt.statement_period_end);

        return res.json({
          model: GEMINI_FREE_MODEL,
          extraction: {
            suggested_transaction_type: null,
            suggested_date: periodEnd ?? periodStart,
            suggested_amount: null,
            suggested_subtotal: null,
            suggested_tax_amount: null,
            suggested_tax_breakdown: [],
            suggested_currency: currency,
            suggested_merchant: institution,
            suggested_category: null,
            suggested_income: null,
            suggested_tax_deducted: null,
            line_items: [],
            summary_note:
              typeof parsedStmt.summary_note === 'string' && parsedStmt.summary_note.trim()
                ? `${parsedStmt.summary_note.trim()} Extracted ${cleanTxs.length} individual transaction(s); statement opening and closing balances are tracked separately.`
                : `Extracted ${cleanTxs.length} individual bank statement transaction(s). Opening and closing balances are tracked separately and excluded from ledger imports.`,
            raw_ai_payload: {
              schema_version: 4,
              extraction_mode: 'statement_multi',
              detected_document_type: 'statement',
              model: GEMINI_FREE_MODEL,
              document_type: 'statement',
              requires_individual_review: true,
              statement_metadata: {
                institution,
                account_name:
                  typeof parsedStmt.account_name === 'string' ? parsedStmt.account_name.trim() || null : null,
                account_last4:
                  typeof parsedStmt.account_last4 === 'string'
                    ? parsedStmt.account_last4.replace(/[^0-9]/g, '').slice(-4) || null
                    : null,
                period_start: periodStart,
                period_end: periodEnd,
                currency,
                opening_balance: toNum(parsedStmt.opening_balance),
                closing_balance: toNum(parsedStmt.closing_balance),
                total_deposits: totalDeposits,
                total_withdrawals: totalWithdrawals,
              },
              statement_transactions: cleanTxs,
            },
          },
        });
      };

      if (isStatementByHint) {
        return await runBankStatementExtraction();
      }

      const instruction = `You are a Canadian financial document data extractor for PennyWise Pro.
Inspect the provided ${documentType || 'financial'} document (${fileName}) and extract suggested summary fields, itemized purchased line items, and tax breakdown for human review.
Rules:
- Extract ONLY values explicitly printed in the document. NEVER invent, guess, or extrapolate missing quantities, unit prices, line totals, subtotals, taxes, dates, invoice numbers, or payment statuses. Use null for any missing or unreadable value.
- If this document is actually a bank or credit card statement (containing opening/closing balances and multiple account transactions), set detected_document_type to "statement".
- For receipts and invoices, extract every individual purchased item into line_items (item_name, quantity, unit_price, line_total, uncertain). Exclude subtotal, tax, tip, and grand total lines from line_items.
- Extract printed tax lines (e.g. ON HST 13%, GST 5%, BC PST 7%) into tax_breakdown (label, rate_percent, amount).
- For invoices, extract invoice_number, customer_name (Bill To / Customer), issue_date (YYYY-MM-DD), due_date (YYYY-MM-DD), payment_status, amount_paid, and balance_due.
- CRITICAL FOR INVOICES: NEVER assume an invoice has been paid. Set payment_status strictly to:
  * "paid" ONLY if explicitly marked Paid / Payment Received in full / Balance Due $0.00.
  * "unpaid" if there is an Amount Due / Balance Due > 0, Net payment terms (e.g. Net 15/30), or remittance instructions without payment confirmation.
  * "partially_paid" if a partial payment/deposit was applied and a balance remains due.
  * "unknown" if payment status is not explicitly indicated.
- For non-invoice documents (receipts, T4s), set invoice_number, customer_name, issue_date, due_date, payment_status, amount_paid, and balance_due to null.
- Suggested categories must match exact PennyWise Pro categories:
  Income: Employment Income, Freelance / Consulting, Investment Income, Rental Income, Other Income.
  Expense: Home Office & Utilities, Software & Subscriptions, Office Supplies, Professional Fees, Meals & Client Meetings, Travel & Transit, Equipment & Hardware, Medical Expenses, Insurance & Licensing, Other Expense.
  Deductions & credits: RRSP Contributions, Charitable Donations.
- For T4 slips, populate suggested_income (Box 14) and suggested_tax_deducted (Box 22) and leave line_items and tax_breakdown empty.
- Never approve tax deductions or assert tax payable. Summarize clearly what was observed for the reviewer.`;

      const parts = [...baseParts, { text: instruction }];

      const response = await ai.models.generateContent({
        model: GEMINI_FREE_MODEL,
        contents: { parts },
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              detected_document_type: {
                type: Type.STRING,
                description: 'Detected document type: "receipt", "invoice", "t4", "statement", or "other".',
                nullable: true,
              },
              suggested_transaction_type: {
                type: Type.STRING,
                description: 'Either "income" or "expense".',
                nullable: true,
              },
              suggested_date: {
                type: Type.STRING,
                description: 'ISO date YYYY-MM-DD if visible on the document.',
                nullable: true,
              },
              suggested_subtotal: {
                type: Type.NUMBER,
                description: 'Pre-tax subtotal printed on receipt or invoice, or null.',
                nullable: true,
              },
              suggested_tax_amount: {
                type: Type.NUMBER,
                description: 'Total sales tax (GST/HST/PST/QST) printed on receipt or invoice, or null.',
                nullable: true,
              },
              suggested_tax_breakdown: {
                type: Type.ARRAY,
                description: 'Printed tax breakdown lines (e.g. ON HST 13%, GST 5%).',
                items: {
                  type: Type.OBJECT,
                  properties: {
                    label: { type: Type.STRING },
                    rate_percent: { type: Type.NUMBER, nullable: true },
                    amount: { type: Type.NUMBER, nullable: true },
                  },
                  required: ['label', 'rate_percent', 'amount'],
                },
              },
              suggested_amount: {
                type: Type.NUMBER,
                description: 'Final grand total dollar amount (or T4 Box 14).',
                nullable: true,
              },
              suggested_currency: {
                type: Type.STRING,
                description: '3-letter ISO currency code (e.g. CAD, USD) if indicated, else null.',
                nullable: true,
              },
              suggested_merchant: {
                type: Type.STRING,
                description: 'Merchant, vendor, issuer, or employer name.',
                nullable: true,
              },
              invoice_number: {
                type: Type.STRING,
                description: 'Invoice number printed on an invoice (e.g., INV-2026-104), or null.',
                nullable: true,
              },
              customer_name: {
                type: Type.STRING,
                description: 'Customer / Bill To name printed on an invoice, or null.',
                nullable: true,
              },
              issue_date: {
                type: Type.STRING,
                description: 'Invoice issue date formatted YYYY-MM-DD, or null.',
                nullable: true,
              },
              due_date: {
                type: Type.STRING,
                description: 'Invoice due date formatted YYYY-MM-DD, or null.',
                nullable: true,
              },
              payment_status: {
                type: Type.STRING,
                description: 'For invoices only: "unpaid", "partially_paid", "paid", or "unknown". Never assume paid.',
                nullable: true,
              },
              amount_paid: {
                type: Type.NUMBER,
                description: 'Amount explicitly shown as paid on an invoice, or null.',
                nullable: true,
              },
              balance_due: {
                type: Type.NUMBER,
                description: 'Remaining balance due printed on an invoice, or null.',
                nullable: true,
              },
              suggested_category: {
                type: Type.STRING,
                description: 'Suggested PennyWise Pro category.',
                nullable: true,
              },
              line_items: {
                type: Type.ARRAY,
                description: 'Purchased line items printed on the receipt or invoice.',
                items: {
                  type: Type.OBJECT,
                  properties: {
                    item_name: { type: Type.STRING },
                    quantity: { type: Type.NUMBER, nullable: true },
                    unit_price: { type: Type.NUMBER, nullable: true },
                    line_total: { type: Type.NUMBER, nullable: true },
                    uncertain: { type: Type.BOOLEAN },
                  },
                  required: ['item_name', 'quantity', 'unit_price', 'line_total', 'uncertain'],
                },
              },
              suggested_income: {
                type: Type.NUMBER,
                description: 'Employment or slip income (e.g. T4 Box 14) if applicable.',
                nullable: true,
              },
              suggested_tax_deducted: {
                type: Type.NUMBER,
                description: 'Income tax deducted (e.g. T4 Box 22) if applicable.',
                nullable: true,
              },
              summary_note: {
                type: Type.STRING,
                description: 'Brief note describing what fields were found and what the user should verify.',
              },
            },
            required: ['summary_note', 'line_items', 'suggested_tax_breakdown'],
          },
        },
      });

      const rawText = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawText);

      if (
        !isT4 &&
        !isInvoice &&
        typeof parsed.detected_document_type === 'string' &&
        parsed.detected_document_type.trim().toLowerCase() === 'statement'
      ) {
        return await runBankStatementExtraction();
      }

      const roundMoney = (v: number) => Math.round(v * 100) / 100;
      const toMoney = (v: unknown): number | null =>
        typeof v === 'number' && Number.isFinite(v) && v >= 0 ? roundMoney(v) : null;
      const toQty = (v: unknown): number | null =>
        typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(v * 1000) / 1000 : null;

      const sanitizedLineItems =
        !isT4 && Array.isArray(parsed.line_items)
          ? parsed.line_items
              .slice(0, 150)
              .map((entry: Record<string, unknown>, idx: number) => {
                const itemName = typeof entry?.item_name === 'string' ? entry.item_name.trim() : '';
                const quantity = toQty(entry?.quantity);
                const unitPrice = toMoney(entry?.unit_price);
                const lineTotal = toMoney(entry?.line_total);
                let uncertain = Boolean(entry?.uncertain);
                if (!itemName || lineTotal === null) uncertain = true;
                if (quantity !== null && unitPrice !== null && lineTotal !== null) {
                  if (Math.abs(roundMoney(quantity * unitPrice) - lineTotal) > 0.02) uncertain = true;
                }
                return {
                  id: `item-${idx + 1}`,
                  item_name: itemName,
                  quantity,
                  unit_price: unitPrice,
                  line_total: lineTotal,
                  uncertain,
                };
              })
              .filter(
                (i: { item_name: string; quantity: number | null; unit_price: number | null; line_total: number | null }) =>
                  i.item_name || i.quantity !== null || i.unit_price !== null || i.line_total !== null,
              )
          : [];

      const sanitizedTaxBreakdown =
        !isT4 && Array.isArray(parsed.suggested_tax_breakdown)
          ? parsed.suggested_tax_breakdown
              .slice(0, 12)
              .map((t: Record<string, unknown>) => ({
                label: typeof t?.label === 'string' && t.label.trim() ? t.label.trim() : 'Sales Tax',
                rate_percent: toMoney(t?.rate_percent),
                amount: toMoney(t?.amount),
              }))
              .filter((t: { label: string; rate_percent: number | null; amount: number | null }) =>
                t.label || t.rate_percent !== null || t.amount !== null,
              )
          : [];

      const subtotal = toMoney(parsed.suggested_subtotal);
      const taxBreakdownSum =
        sanitizedTaxBreakdown.some((t: { amount: number | null }) => t.amount !== null)
          ? roundMoney(
              sanitizedTaxBreakdown.reduce(
                (acc: number, t: { amount: number | null }) => acc + (t.amount ?? 0),
                0,
              ),
            )
          : null;
      const taxAmount = toMoney(parsed.suggested_tax_amount) ?? taxBreakdownSum;
      const grandTotal = toMoney(parsed.suggested_amount);
      const currency =
        typeof parsed.suggested_currency === 'string' && /^[A-Z]{3}$/i.test(parsed.suggested_currency.trim())
          ? parsed.suggested_currency.trim().toUpperCase()
          : null;

      const toIsoDate = (val: unknown): string | null =>
        typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val.trim()) ? val.trim() : null;

      const rawPaymentStatus =
        typeof parsed.payment_status === 'string'
          ? parsed.payment_status.trim().toLowerCase().replace(/[\s-]+/g, '_')
          : '';
      const invoicePaymentStatus: 'unpaid' | 'partially_paid' | 'paid' | 'unknown' | null = isInvoice
        ? rawPaymentStatus === 'unpaid' ||
          rawPaymentStatus === 'partially_paid' ||
          rawPaymentStatus === 'paid' ||
          rawPaymentStatus === 'unknown'
          ? rawPaymentStatus
          : 'unknown'
        : null;
      const invoiceNumber =
        isInvoice && typeof parsed.invoice_number === 'string' && parsed.invoice_number.trim()
          ? parsed.invoice_number.trim().slice(0, 80)
          : null;
      const customerName =
        isInvoice && typeof parsed.customer_name === 'string' && parsed.customer_name.trim()
          ? parsed.customer_name.trim().slice(0, 160)
          : null;
      const issueDate = isInvoice ? (toIsoDate(parsed.issue_date) ?? toIsoDate(parsed.suggested_date)) : null;
      const dueDate = isInvoice ? toIsoDate(parsed.due_date) : null;
      const amountPaid = isInvoice ? toMoney(parsed.amount_paid) : null;
      const balanceDue = isInvoice ? toMoney(parsed.balance_due) : null;

      return res.json({
        model: GEMINI_FREE_MODEL,
        extraction: {
          suggested_transaction_type:
            parsed.suggested_transaction_type === 'income' || parsed.suggested_transaction_type === 'expense'
              ? parsed.suggested_transaction_type
              : isT4
                ? 'income'
                : 'expense',
          suggested_date: issueDate ?? toIsoDate(parsed.suggested_date),
          suggested_amount: grandTotal,
          suggested_subtotal: subtotal,
          suggested_tax_amount: taxAmount,
          suggested_tax_breakdown: sanitizedTaxBreakdown,
          suggested_currency: currency,
          line_items: sanitizedLineItems,
          suggested_merchant: typeof parsed.suggested_merchant === 'string' ? parsed.suggested_merchant : null,
          suggested_category: typeof parsed.suggested_category === 'string' ? parsed.suggested_category : null,
          suggested_income: isT4 ? toMoney(parsed.suggested_income) : null,
          suggested_tax_deducted: isT4 ? toMoney(parsed.suggested_tax_deducted) : null,
          invoice_number: invoiceNumber,
          customer_name: customerName,
          issue_date: issueDate,
          due_date: dueDate,
          payment_status: invoicePaymentStatus,
          amount_paid: amountPaid,
          balance_due: balanceDue,
          summary_note:
            parsed.summary_note || 'AI extraction completed. Please review and verify every field before confirming.',
          raw_ai_payload: {
            schema_version: 3,
            extraction_mode: 'single_document',
            model: GEMINI_FREE_MODEL,
            fields: {
              merchant: parsed.suggested_merchant ?? null,
              date: issueDate ?? toIsoDate(parsed.suggested_date),
              subtotal,
              tax: taxAmount,
              tax_breakdown: sanitizedTaxBreakdown,
              total: grandTotal,
              currency,
              line_items: sanitizedLineItems,
              ...(isInvoice
                ? {
                    invoice_number: invoiceNumber,
                    customer_name: customerName,
                    issue_date: issueDate,
                    due_date: dueDate,
                    payment_status: invoicePaymentStatus,
                    amount_paid: amountPaid,
                    balance_due: balanceDue,
                  }
                : {}),
            },
          },
        },
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Document extraction failed.';
      return res.status(502).json({ error: message });
    }
  });

  // 3. Server-side Gemini Canadian Tax Assistant endpoint
  app.post('/api/ai/tax-assistant', async (req, res) => {
    try {
      const ai = getGeminiClient();
      if (!ai) {
        return res.status(503).json({
          error:
            'GEMINI_API_KEY is not configured on the server. Configure it in Settings > Secrets or deploy the tax-assistant Supabase Edge Function.',
        });
      }

      const { message, history, userSummary, language } = req.body as {
        message?: string;
        history?: Array<{ role: 'user' | 'assistant'; content: string }>;
        language?: string;
        userSummary?: {
          province?: string;
          taxYear?: number;
          period?: string;
          periodLabel?: string;
          verifiedIncome?: number;
          verifiedExpenses?: number;
          totalIncome?: number;
          totalExpenses?: number;
          incomeMinusExpenses?: number;
          totalDeductionsCredits?: number;
          transactionCount?: number;
          topCategories?: Array<{ category: string; total: number }>;
        };
      };

      if (!message || !message.trim()) {
        return res.status(400).json({ error: 'Message is required.' });
      }

      const contextSummary = {
        totalIncome: Number(userSummary?.totalIncome ?? 0),
        totalExpenses: Number(userSummary?.totalExpenses ?? 0),
        incomeMinusExpenses: Number(userSummary?.incomeMinusExpenses ?? 0),
        totalDeductionsCredits: Number(userSummary?.totalDeductionsCredits ?? 0),
        verifiedIncome: Number(userSummary?.verifiedIncome ?? 0),
        verifiedExpenses: Number(userSummary?.verifiedExpenses ?? 0),
        transactionCount: Number(userSummary?.transactionCount ?? 0),
      };

      const isFrench = language === 'fr' || language?.startsWith('fr');

      const systemInstruction = `You are Penny, PennyWise Pro's friendly, trustworthy AI financial companion for Canadian taxpayers.
Strict Operating Rules:
1. Answer general Canadian tax questions, explain financial summaries and expense categories in simple language, guide clients on document preparation, and help identify missing records.
2. Ground all Canadian tax references in the curated official Canada Revenue Agency (CRA) references listed below. Do NOT invent CRA API integrations, fake form numbers, or unverified tax rules.
3. Keep answers concise: maximum ~120 words, using plain paragraphs or short bullet points.
4. Do NOT add tax-year parenthetical tags like "(2025 / 2026)" after terms, forms, or reference names.
5. Do NOT add a closing disclaimer paragraph (the interface already displays a disclaimer under the input).
6. Never claim to be a licensed CPA or tax lawyer, never guarantee deductions, never claim to access another client's data, modify database transactions, approve deductions, or submit returns to the CRA, and never describe "income minus recorded expenses" as confirmed taxable income or tax payable.
7. Language Requirement: Respond entirely in ${
        isFrench
          ? 'fluent, professional Canadian French (français canadien) using official CRA French terminology (REER, CELI, CELIAPP, TPS/TVH, ARC, T4, T2125)'
          : 'English'
      }.

Current Authenticated User's Own Summary (Read-Only, matching Dashboard KPIs):
- Province/Territory: ${userSummary?.province ?? 'ON'}
- Selected Tax Year & Period: ${userSummary?.periodLabel ?? `${userSummary?.taxYear ?? 2026} Tax Year · Full Period`}
- Total Recorded Income: CAD $${contextSummary.totalIncome.toFixed(2)} (Verified: CAD $${contextSummary.verifiedIncome.toFixed(2)})
- Total Recorded Expenses: CAD $${contextSummary.totalExpenses.toFixed(2)} (Verified: CAD $${contextSummary.verifiedExpenses.toFixed(2)})
- Net Recorded Cash Flow (Income minus Expenses, not taxable income): CAD $${contextSummary.incomeMinusExpenses.toFixed(2)}
- Recorded Deductions & Credits (RRSP / Charitable, excluded from Expenses): CAD $${Number(userSummary?.totalDeductionsCredits ?? 0).toFixed(2)}
- Recorded Transactions Count: ${contextSummary.transactionCount}
- Top Expense Categories: ${(userSummary?.topCategories ?? [])
        .map((c) => `${c.category} ($${Number(c.total).toFixed(2)})`)
        .join(', ') || 'None yet'}

Curated Official CRA References:
${CURATED_CRA_REFERENCES.map((ref) => `- ${ref.title}: ${ref.summary} [${isFrench && ref.urlFr ? ref.urlFr : ref.url}]`).join('\n')}`;

      const recentHistory = (history ?? []).slice(-8).map((item) => ({
        role: item.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: item.content }],
      }));

      const response = await ai.models.generateContent({
        model: GEMINI_FREE_MODEL,
        contents: [...recentHistory, { role: 'user', parts: [{ text: message.trim() }] }],
        config: {
          systemInstruction,
        },
      });

      const reply = response.text?.trim();
      if (!reply) {
        return res.status(502).json({ error: 'Gemini returned an empty response.' });
      }

      const combinedLower = `${message} ${reply}`.toLowerCase();
      const matchedCitations = CURATED_CRA_REFERENCES.filter((ref) => {
        if (ref.id === 'cra-t4') return combinedLower.includes('t4') || combinedLower.includes('box 14') || combinedLower.includes('box 22');
        if (ref.id === 'cra-business-expenses')
          return combinedLower.includes('t2125') || combinedLower.includes('business expense') || combinedLower.includes('deduct');
        if (ref.id === 'cra-rrsp') return combinedLower.includes('rrsp') || combinedLower.includes('retirement');
        if (ref.id === 'cra-tfsa') return combinedLower.includes('tfsa');
        if (ref.id === 'cra-home-office')
          return combinedLower.includes('home office') || combinedLower.includes('t2200') || combinedLower.includes('workspace');
        if (ref.id === 'cra-medical') return combinedLower.includes('medical');
        if (ref.id === 'cra-gst-hst') return combinedLower.includes('gst') || combinedLower.includes('hst') || combinedLower.includes('30,000');
        if (ref.id === 'cra-deadlines')
          return combinedLower.includes('deadline') || combinedLower.includes('april 30') || combinedLower.includes('june 15');
        return false;
      });

      const rawCitations = matchedCitations.length > 0 ? matchedCitations : CURATED_CRA_REFERENCES.slice(0, 2);
      const citations = rawCitations.map((ref) => ({
        ...ref,
        url: isFrench && ref.urlFr ? ref.urlFr : ref.url,
      }));

      return res.json({
        model: GEMINI_FREE_MODEL,
        reply,
        citations,
        contextSummary,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Tax assistant request failed.';
      return res.status(502).json({ error: message });
    }
  });

  // 3b. Server-side Gemini Personalized Learn Tips endpoint
  app.post('/api/ai/learn-tips', async (req, res) => {
    try {
      const ai = getGeminiClient();
      if (!ai) {
        return res.status(503).json({
          error: 'GEMINI_API_KEY is not configured on the server.',
        });
      }

      const raw = (req.body ?? {}) as {
        province?: unknown;
        taxYear?: unknown;
        incomeTypes?: unknown;
        missingChecklistDocs?: unknown;
        upcomingDeadlines?: unknown;
      };

      const province =
        typeof raw.province === 'string' && /^[A-Z]{2}$/.test(raw.province.trim().toUpperCase())
          ? raw.province.trim().toUpperCase()
          : 'ON';
      const parsedYear = Number(raw.taxYear);
      const taxYear = Number.isInteger(parsedYear) && parsedYear >= 2020 && parsedYear <= 2035 ? parsedYear : 2026;

      const sanitizeStringList = (input: unknown, maxItems: number, maxLen: number): string[] => {
        if (!Array.isArray(input)) return [];
        return input
          .filter((item): item is string => typeof item === 'string')
          .map((item) => item.trim().slice(0, maxLen))
          .filter(Boolean)
          .slice(0, maxItems);
      };

      const incomeTypes = sanitizeStringList(raw.incomeTypes, 10, 60);
      const missingChecklistDocs = sanitizeStringList(raw.missingChecklistDocs, 10, 80);
      const upcomingDeadlines = Array.isArray(raw.upcomingDeadlines)
        ? raw.upcomingDeadlines
            .slice(0, 6)
            .map((entry) => {
              const obj = (entry ?? {}) as Record<string, unknown>;
              const label = typeof obj.label === 'string' ? obj.label.trim().slice(0, 80) : '';
              const date = typeof obj.date === 'string' ? obj.date.trim().slice(0, 32) : '';
              const detail = typeof obj.detail === 'string' ? obj.detail.trim().slice(0, 120) : '';
              return label && date ? { label, date, detail } : null;
            })
            .filter((d): d is { label: string; date: string; detail: string } => Boolean(d))
        : [];

      const allowedRefIds = CURATED_CRA_REFERENCES.map((r) => r.id);
      const refById = new Map(CURATED_CRA_REFERENCES.map((r) => [r.id, r]));

      const systemInstruction = `You write concise, general Canadian tax education tips for the PennyWise Pro Learn page.
Strict Rules:
1. Return exactly 3 personalized educational tips grounded in the client's income types, missing tax checklist documents, and upcoming CRA deadlines.
2. Keep every tip strictly general Canadian tax information — NEVER give personalized tax advice, NEVER tell the client what to claim, NEVER guarantee deductions or refunds, and NEVER cite unverified CRA rules.
3. Each tip must have:
   - title: a clear, single-line title (maximum 65 characters, no emojis).
   - body: 1 to 2 concise sentences maximum (under 220 characters total), informative and neutral in tone.
   - referenceId: MUST be one of the exact approved CRA reference IDs listed below.
4. Format any dates as "Mon D, YYYY" (for example, "Mar 1, 2027" or "Apr 30, 2027").
5. Spread the 3 tips across the client's most relevant signals (e.g., an income type they have, a missing checklist document, and an upcoming CRA deadline when available).

Approved CRA References (use exact id for referenceId):
${CURATED_CRA_REFERENCES.map((r) => `- ${r.id}: ${r.title} — ${r.summary}`).join('\n')}`;

      const userPrompt = `Client Learning Context (Read-Only):
- Province/Territory: ${province}
- Tax Year: ${taxYear}
- Recorded Income Types: ${incomeTypes.length > 0 ? incomeTypes.join(', ') : 'None recorded yet'}
- Missing Tax Checklist Documents: ${missingChecklistDocs.length > 0 ? missingChecklistDocs.join(', ') : 'None missing'}
- Upcoming CRA Deadlines: ${
        upcomingDeadlines.length > 0
          ? upcomingDeadlines
              .map((d) => `${d.label} (${d.date}${d.detail ? ` — ${d.detail}` : ''})`)
              .join('; ')
          : 'Standard CRA individual filing deadlines'
      }

Generate 3 distinct general-information tips tailored to this context.`;

      const response = await ai.models.generateContent({
        model: GEMINI_FREE_MODEL,
        contents: userPrompt,
        config: {
          systemInstruction,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              tips: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    body: { type: Type.STRING },
                    referenceId: { type: Type.STRING, enum: allowedRefIds },
                  },
                  required: ['title', 'body', 'referenceId'],
                },
              },
            },
            required: ['tips'],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim()) as {
        tips?: Array<{ title?: unknown; body?: unknown; referenceId?: unknown }>;
      };

      const rawTips = Array.isArray(parsed.tips) ? parsed.tips : [];
      const validatedTips = rawTips
        .slice(0, 3)
        .map((item, idx) => {
          const title = typeof item?.title === 'string' ? item.title.trim().replace(/\s+/g, ' ') : '';
          const body = typeof item?.body === 'string' ? item.body.trim().replace(/\s+/g, ' ') : '';
          const refId = typeof item?.referenceId === 'string' ? item.referenceId.trim() : '';
          const ref = refById.get(refId) ?? CURATED_CRA_REFERENCES[CURATED_CRA_REFERENCES.length - 1];
          if (!title || !body) return null;
          return {
            id: `ai-tip-${idx + 1}`,
            title: title.slice(0, 90),
            body: body.slice(0, 320),
            referenceId: ref.id,
            referenceTitle: ref.title,
            referenceUrl: ref.url,
          };
        })
        .filter((t): t is NonNullable<typeof t> => Boolean(t));

      if (validatedTips.length < 3) {
        return res.status(502).json({ error: 'Gemini returned fewer than 3 valid tips.' });
      }

      return res.json({
        model: GEMINI_FREE_MODEL,
        tips: validatedTips,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to generate learning tips.';
      return res.status(502).json({ error: message });
    }
  });

  // 4. Authenticated Client Inquiry creation endpoint
  // Identifies caller strictly from Supabase JWT, verifies active client_admin_assignments row,
  // and uses the assignment's admin_id as the recipient (never trusting browser-supplied IDs).
  app.post('/api/client-inquiries', async (req, res) => {
    try {
      const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
      const supabaseAnonKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
      const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

      if (!supabaseUrl || !supabaseAnonKey || supabaseUrl.includes('YOUR_PROJECT_REF')) {
        return res.status(503).json({
          error: 'Supabase is not configured on the server.',
        });
      }

      const authHeader = req.headers.authorization;
      const bearerMatch =
        typeof authHeader === 'string' ? authHeader.match(/^Bearer\s+(.+)$/i) : null;
      const accessToken = bearerMatch?.[1]?.trim();

      if (!accessToken) {
        return res.status(401).json({ error: 'Authentication required.' });
      }

      const userClient = createClient(supabaseUrl, supabaseAnonKey, {
        auth: { persistSession: false, autoRefreshToken: false },
        global: {
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
        },
      });

      const {
        data: { user },
        error: userErr,
      } = await userClient.auth.getUser(accessToken);

      if (userErr || !user) {
        return res.status(401).json({ error: 'Invalid or expired authentication token.' });
      }

      // Strictly read only subject and message from req.body (ignore any client_id / admin_id)
      const body = (req.body ?? {}) as Record<string, unknown>;
      const cleanSubject = typeof body.subject === 'string' ? body.subject.trim() : '';
      const cleanMessage = typeof body.message === 'string' ? body.message.trim() : '';

      if (!cleanSubject) {
        return res.status(400).json({ error: 'Subject is required.' });
      }
      if (cleanSubject.length > 150) {
        return res.status(400).json({ error: 'Subject must be 150 characters or fewer.' });
      }
      if (!cleanMessage) {
        return res.status(400).json({ error: 'Message is required.' });
      }
      if (cleanMessage.length > 5000) {
        return res.status(400).json({ error: 'Message must be 5000 characters or fewer.' });
      }

      const serviceClient =
        supabaseServiceRoleKey && !supabaseServiceRoleKey.startsWith('YOUR_')
          ? createClient(supabaseUrl, supabaseServiceRoleKey, {
              auth: { persistSession: false, autoRefreshToken: false },
            })
          : null;

      const dbClient = serviceClient ?? userClient;

      // Require an active client_admin_assignments row for the JWT-authenticated client
      const { data: assignment, error: assignmentErr } = await dbClient
        .from('client_admin_assignments')
        .select('admin_id')
        .eq('client_id', user.id)
        .eq('active', true)
        .order('assigned_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (assignmentErr) {
        return res.status(500).json({
          error: 'Unable to verify tax advisor assignment.',
        });
      }

      if (!assignment || !assignment.admin_id) {
        return res.status(403).json({
          error: 'No tax advisor assigned yet',
        });
      }

      const assignedAdminId: string = assignment.admin_id;

      // Insert inquiry using JWT user.id and the server-resolved assignedAdminId
      const { data: insertedInquiry, error: insertErr } = await dbClient
        .from('client_inquiries')
        .insert({
          client_id: user.id,
          admin_id: assignedAdminId,
          subject: cleanSubject,
          message: cleanMessage,
          status: 'open',
          email_delivery_status: 'not_configured',
        })
        .select('*')
        .single();

      if (!insertErr && insertedInquiry) {
        return res.status(201).json({ inquiry: insertedInquiry });
      }

      // If direct table insert is blocked by RLS when running without a service role key,
      // fall back to the caller-scoped submit_client_inquiry RPC (which uses auth.uid()).
      if (!serviceClient && insertErr && (insertErr.code === '42501' || insertErr.message.toLowerCase().includes('row-level security'))) {
        const { data: rpcData, error: rpcErr } = await userClient.rpc('submit_client_inquiry', {
          p_subject: cleanSubject,
          p_message: cleanMessage,
        });
        if (rpcErr) {
          return res.status(500).json({ error: rpcErr.message || 'Unable to submit inquiry.' });
        }
        const rpcRow = Array.isArray(rpcData) ? rpcData[0] : rpcData;
        if (!rpcRow || typeof rpcRow !== 'object') {
          return res.status(500).json({ error: 'Inquiry was submitted but no record was returned.' });
        }
        return res.status(201).json({
          inquiry: {
            ...(rpcRow as Record<string, unknown>),
            client_id: user.id,
            admin_id: assignedAdminId,
          },
        });
      }

      return res.status(500).json({
        error: insertErr?.message || 'Unable to create client inquiry.',
      });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Unexpected error creating client inquiry.',
      });
    }
  });

  // 5. Server-side Resend notification endpoint (honestly reports when unconfigured)
  app.post('/api/email/send', async (req, res) => {
    try {
      const resendApiKey = process.env.RESEND_API_KEY;
      const fromEmail = process.env.RESEND_FROM_EMAIL || 'PennyWise Pro <onboarding@resend.dev>';

      const { recipientEmail, recipientName, subject, summaryLine, appointmentDate, appointmentTime } = req.body as {
        recipientEmail?: string;
        recipientName?: string;
        subject?: string;
        summaryLine?: string;
        appointmentDate?: string;
        appointmentTime?: string;
      };

      if (!recipientEmail || !subject || !summaryLine) {
        return res.status(400).json({ error: 'recipientEmail, subject, and summaryLine are required.' });
      }

      if (!resendApiKey || resendApiKey.startsWith('re_YOUR_')) {
        return res.json({
          configured: false,
          delivered: false,
          message:
            'Resend API is not configured. In-app notification was recorded, but no external email was sent. Set RESEND_API_KEY in Supabase Edge Function secrets (or server environment) to activate Resend delivery.',
        });
      }

      const escapeHtmlText = (input: string) =>
        input
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&#39;');

      const escapedRecipientName = escapeHtmlText(recipientName || 'Client');
      const escapedSummaryLine = escapeHtmlText(summaryLine).replace(/\r?\n/g, '<br/>');
      const escapedDate = appointmentDate ? escapeHtmlText(appointmentDate) : '';
      const escapedTime = appointmentTime ? escapeHtmlText(appointmentTime) : '';

      const safeHtml = `
        <div style="font-family: Arial, sans-serif; color: #1e2421; max-width: 560px; margin: 0 auto; padding: 24px;">
          <h2 style="color: #173d35; margin-bottom: 12px;">PennyWise Pro Portal Notification</h2>
          <p>Hello ${escapedRecipientName},</p>
          <p>${escapedSummaryLine}</p>
          ${
            escapedDate && escapedTime
              ? `<p style="background: #f7f5ef; border: 1px solid #e5e1d8; padding: 12px; border-radius: 6px;">
                  <strong>Date:</strong> ${escapedDate}<br/>
                  <strong>Time:</strong> ${escapedTime}
                </p>`
              : ''
          }
          <p style="font-size: 13px; color: #56615c; margin-top: 20px;">
            For your confidentiality, financial figures and tax documents are never included in email notifications. Sign in to PennyWise Pro to review details.
          </p>
        </div>
      `;

      const resendRes = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [recipientEmail],
          subject,
          html: safeHtml,
        }),
      });

      if (!resendRes.ok) {
        const errText = await resendRes.text();
        return res.status(502).json({
          configured: true,
          delivered: false,
          message: `Resend rejected the email request: ${errText}`,
        });
      }

      const data = await resendRes.json();
      return res.json({
        configured: true,
        delivered: true,
        emailId: data.id,
        message: 'Notification email delivered via Resend.',
      });
    } catch (err) {
      return res.status(500).json({
        configured: true,
        delivered: false,
        message: err instanceof Error ? err.message : 'Unexpected error calling Resend.',
      });
    }
  });

  // 5. Vite Dev Middleware / Static Production Assets
  let viteServer: { close: () => Promise<void> } | null = null;
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: !disableHmr,
        ws: disableHmr ? false : undefined,
        watch: disableHmr ? null : undefined,
      },
      appType: 'spa',
    });
    viteServer = vite;
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const httpServer = app.listen(PORT, '0.0.0.0', () => {
    console.log(`PennyWise Pro server running at http://0.0.0.0:${PORT}`);
  });

  const shutdown = async () => {
    httpServer.close();
    if (viteServer) {
      await viteServer.close().catch(() => {});
    }
    process.exit(0);
  };

  process.once('SIGTERM', () => {
    void shutdown();
  });
  process.once('SIGINT', () => {
    void shutdown();
  });
}

startServer().catch((err) => {
  console.error('Failed to start PennyWise Pro server:', err);
  process.exit(1);
});
