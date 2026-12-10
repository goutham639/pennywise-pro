// Supabase Edge Function: tax-assistant
// Deploy: supabase functions deploy tax-assistant
// Required secrets: GEMINI_API_KEY, SUPABASE_URL, SUPABASE_ANON_KEY

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';
const RETRYABLE_GEMINI_STATUSES = new Set([429, 500, 503]);
const GEMINI_RETRY_BACKOFF_MS = [1000, 2000, 4000];
const FRIENDLY_BUSY_ERROR = 'Penny is very busy right now — please try again in a moment.';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const CURATED_CRA_REFERENCES = [
  {
    id: 'cra-t4',
    title: 'T4 Statement of Remuneration Paid',
    taxYear: '2025 / 2026',
    url: 'https://www.canada.ca/en/revenue-agency/services/tax/individuals/topics/about-your-tax-return/tax-return/completing-a-tax-return/tax-slips/understand-your-tax-slips/t4-slips/t4-statement-remuneration-paid.html',
    summary: 'Box 14 reports employment income; Box 22 reports income tax deducted; Boxes 16/16A report CPP/CPP2 contributions; Box 18 reports EI premiums.',
  },
  {
    id: 'cra-business-expenses',
    title: 'Business Expenses (Form T2125)',
    taxYear: '2025 / 2026',
    url: 'https://www.canada.ca/en/revenue-agency/services/tax/businesses/topics/sole-proprietorships-partnerships/business-expenses.html',
    summary: 'Reasonable current expenses incurred to earn business income may be deductible when supported by receipts and invoices.',
  },
  {
    id: 'cra-meals-entertainment',
    title: 'Meals and Entertainment (allowable part only)',
    taxYear: '2025 / 2026',
    category: 'Self-Employment',
    url: 'https://www.canada.ca/en/revenue-agency/services/tax/businesses/topics/sole-proprietorships-partnerships/business-expenses.html#mealsandentertainmentallowablepartonly',
    summary: 'Generally only 50% of the lesser of the amount spent or a reasonable amount for business meals, beverages, and entertainment is deductible, including while travelling; exceptions include costs billed to a client on the invoice and events for all employees; keep receipts and note the business purpose.',
  },
  {
    id: 'cra-rrsp',
    title: 'RRSP Contribution & Deduction Rules',
    taxYear: '2025 / 2026',
    url: 'https://www.canada.ca/en/revenue-agency/services/tax/individuals/topics/rrsps-related-plans/registered-retirement-savings-plan-rrsp.html',
    summary: 'Annual deduction limit is generally 18% of prior-year earned income up to the CRA annual maximum, plus unused deduction room shown on your Notice of Assessment.',
  },
  {
    id: 'cra-home-office',
    title: 'Home Office Expenses for Employees (T2200)',
    taxYear: '2025 / 2026',
    url: 'https://www.canada.ca/en/revenue-agency/services/tax/individuals/topics/about-your-tax-return/tax-return/completing-a-tax-return/deductions-credits-expenses/line-22900-other-employment-expenses/work-space-home-expenses.html',
    summary: 'Detailed method requires employer-signed Form T2200 and reasonable workspace allocation of eligible expenses.',
  },
  {
    id: 'cra-deadlines',
    title: 'Canadian Individual Filing & Payment Deadlines',
    taxYear: '2025 / 2026',
    url: 'https://www.canada.ca/en/revenue-agency/services/tax/individuals/topics/important-dates-individuals.html',
    summary: 'Most individuals must file by April 30. Self-employed individuals and spouses file by June 15, though any balance owing is still due April 30.',
  },
  {
    id: 'cra-gst-hst',
    title: 'GST/HST Small Supplier Registration Threshold',
    taxYear: '2025 / 2026',
    url: 'https://www.canada.ca/en/revenue-agency/services/tax/businesses/topics/gst-hst-businesses/when-register-charge.html',
    summary: 'Small suppliers with $30,000 or less in taxable revenues over four consecutive calendar quarters generally do not have to register for GST/HST.',
  },
];

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Missing Authorization header.' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
    const geminiApiKey = Deno.env.get('GEMINI_API_KEY');

    if (!geminiApiKey) {
      return new Response(
        JSON.stringify({ error: 'GEMINI_API_KEY is not configured in Supabase Edge Function secrets.' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      );
    }

    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const {
      data: { user },
      error: authError,
    } = await userClient.auth.getUser();

    if (authError || !user) {
      return new Response(JSON.stringify({ error: 'Unauthorized session.' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const {
      message,
      taxYear: requestedTaxYear,
      period: requestedPeriod,
      customStart,
      customEnd,
      language,
    } = await req.json();
    const isFrench = typeof language === 'string' && language.toLowerCase().startsWith('fr');
    if (!message || typeof message !== 'string' || !message.trim()) {
      return new Response(JSON.stringify({ error: 'A question message is required.' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Fetch ONLY the authenticated user's own profile & summarized financial records (RLS enforced)
    const [{ data: profile }, { data: transactions }, { data: recentChat }] = await Promise.all([
      userClient.from('profiles').select('province, preferred_tax_year, role').eq('id', user.id).single(),
      userClient
        .from('transactions')
        .select('id, type, amount, category, status, transaction_date')
        .eq('client_id', user.id),
      userClient
        .from('chat_messages')
        .select('role, content, created_at')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(8),
    ]);

    // Mirror src/utils/finance.ts calculateDashboardSummary so Live Mode totals match Dashboard KPIs exactly
    const activeTaxYear = String(requestedTaxYear ?? profile?.preferred_tax_year ?? 2026);
    const activePeriod = typeof requestedPeriod === 'string' && requestedPeriod ? requestedPeriod : 'full';
    const deductionCategories = new Set([
      'RRSP Contributions',
      'Charitable Donations',
      'RRSP / Charitable',
      'RRSP Contribution',
      'Charitable Donation',
    ]);
    const isDeductionCreditTx = (t: { type?: string | null; category?: string | null }) => {
      if (t.type === 'income') return false;
      const cat = (t.category ?? '').trim();
      if (!cat) return false;
      if (deductionCategories.has(cat)) return true;
      const lower = cat.toLowerCase();
      return lower.includes('rrsp') || lower.includes('charit');
    };

    const filteredTransactions = (transactions ?? []).filter((tx) => {
      const d = String(tx.transaction_date ?? '');
      if (activePeriod === 'custom') {
        if (customStart && d < customStart) return false;
        if (customEnd && d > customEnd) return false;
        return true;
      }
      if (activeTaxYear !== 'all' && !d.startsWith(`${activeTaxYear}-`)) return false;
      const month = Number(d.slice(5, 7));
      if (activePeriod === 'q1') return month >= 1 && month <= 3;
      if (activePeriod === 'q2') return month >= 4 && month <= 6;
      if (activePeriod === 'q3') return month >= 7 && month <= 9;
      if (activePeriod === 'q4') return month >= 10 && month <= 12;
      return true;
    });

    // Mirror src/utils/finance.ts getCleanTransactionsWithoutDuplicates: the same purchase
    // recorded twice (e.g. receipt + bank statement) — same type, amount within 1¢, dates
    // within 3 days — is counted once, exactly like the Dashboard.
    const dedupedTransactions: typeof filteredTransactions = [];
    const skipped = new Set<number>();
    for (let i = 0; i < filteredTransactions.length; i++) {
      if (skipped.has(i)) continue;
      const a = filteredTransactions[i];
      for (let j = i + 1; j < filteredTransactions.length; j++) {
        if (skipped.has(j)) continue;
        const b = filteredTransactions[j];
        if (a.type !== b.type || Math.abs(Number(a.amount) - Number(b.amount)) >= 0.01) continue;
        const dayDiff =
          Math.abs(new Date(String(a.transaction_date)).getTime() - new Date(String(b.transaction_date)).getTime()) /
          86_400_000;
        if (dayDiff <= 3) skipped.add(j);
      }
      dedupedTransactions.push(a);
    }

    let incomeCents = 0;
    let expenseCents = 0;
    let deductionsCreditsCents = 0;
    let verifiedIncomeCents = 0;
    let verifiedExpenseCents = 0;
    const expenseCatMap = new Map<string, number>();

    for (const tx of dedupedTransactions) {
      const cents = Math.round(Number(tx.amount) * 100);
      if (!Number.isFinite(cents) || cents <= 0) continue;
      if (tx.type === 'income') {
        incomeCents += cents;
        if (tx.status === 'verified') verifiedIncomeCents += cents;
      } else if (isDeductionCreditTx(tx)) {
        deductionsCreditsCents += cents;
      } else {
        expenseCents += cents;
        if (tx.status === 'verified') verifiedExpenseCents += cents;
        const cat = String(tx.category || 'Uncategorized');
        expenseCatMap.set(cat, (expenseCatMap.get(cat) ?? 0) + cents);
      }
    }

    const contextSummary = {
      totalIncome: incomeCents / 100,
      totalExpenses: expenseCents / 100,
      incomeMinusExpenses: (incomeCents - expenseCents) / 100,
      verifiedIncome: verifiedIncomeCents / 100,
      verifiedExpenses: verifiedExpenseCents / 100,
      transactionCount: dedupedTransactions.length,
    };
    const totalDeductionsCredits = deductionsCreditsCents / 100;
    const topCategories = Array.from(expenseCatMap.entries())
      .map(([category, cents]) => ({ category, total: cents / 100 }))
      .sort((a, b) => b.total - a.total)
      .slice(0, 5);

    const periodLabels: Record<string, string> = {
      full: 'Full Period',
      q1: 'Q1 (Jan–Mar)',
      q2: 'Q2 (Apr–Jun)',
      q3: 'Q3 (Jul–Sep)',
      q4: 'Q4 (Oct–Dec)',
    };
    const periodLabel =
      activePeriod === 'custom'
        ? `Custom Range (${customStart || 'Start'} – ${customEnd || 'Present'})`
        : `${activeTaxYear === 'all' ? 'All Tax Years' : `${activeTaxYear} Tax Year`} · ${periodLabels[activePeriod] ?? 'Full Period'}`;

    const systemInstruction = `You are Penny, PennyWise Pro's friendly, trustworthy AI financial companion for Canadian taxpayers.
Rules:
1. Provide general Canadian tax and financial literacy information grounded ONLY in the curated CRA references provided below. Do not invent CRA rules, tax brackets, or external API integrations.
2. Keep answers concise: maximum ~120 words, using plain paragraphs or short bullet points.
3. Do NOT add tax-year parenthetical tags like "(2025 / 2026)" after terms, forms, or source names.
4. Do NOT add a closing disclaimer paragraph (the interface already displays a disclaimer under the input).
5. Never claim to be a licensed CPA or tax lawyer, never guarantee deductions, never claim to modify financial records, approve deductions, or submit tax returns to the CRA, and never refer to income minus recorded expenses as confirmed taxable income or tax payable.
6. ${isFrench
  ? 'LANGUAGE: Reply ONLY in professional Canadian French (français canadien), using "vous" and official CRA French terminology: ARC, REER, CELI, CELIAPP, TPS/TVH, feuillet T4, déclaration de revenus, avis de cotisation, NAS. Format amounts the Canadian French way, e.g. "2 103,74 $". The context below is in English; translate it in your answer.'
  : 'LANGUAGE: Reply in clear Canadian English. Format amounts like "$2,103.74".'}

Authenticated User Context (Read-Only Summary, matching Dashboard KPIs):
- Province: ${profile?.province ?? 'ON'}
- Selected Tax Year & Period: ${periodLabel}
- Total Recorded Income: CAD $${contextSummary.totalIncome.toFixed(2)} (Verified: CAD $${contextSummary.verifiedIncome.toFixed(2)})
- Total Recorded Expenses: CAD $${contextSummary.totalExpenses.toFixed(2)} (Verified: CAD $${contextSummary.verifiedExpenses.toFixed(2)})
- Net Recorded Cash Flow (Income minus Expenses, not taxable income): CAD $${contextSummary.incomeMinusExpenses.toFixed(2)}
- Recorded Deductions & Credits (RRSP / Charitable, excluded from Expenses): CAD $${totalDeductionsCredits.toFixed(2)}
- Recorded Transactions Count: ${contextSummary.transactionCount}
- Top Expense Categories: ${topCategories.map((c) => `${c.category} ($${c.total.toFixed(2)})`).join(', ') || 'None yet'}

Curated Official CRA References:
${CURATED_CRA_REFERENCES.map((r) => `- ${r.title}: ${r.summary} [${r.url}]`).join('\n')}`;

    const sortedRecentChat = [...(recentChat ?? [])].sort((a, b) => {
      const aTime = Date.parse(a.created_at ?? '') || 0;
      const bTime = Date.parse(b.created_at ?? '') || 0;
      if (aTime !== bTime) return aTime - bTime;
      const aRank = a.role === 'user' ? 0 : 1;
      const bRank = b.role === 'user' ? 0 : 1;
      return aRank - bRank;
    });

    const firstUserIdx = sortedRecentChat.findIndex((m) => m.role === 'user');
    const trimmedHistory = firstUserIdx === -1 ? [] : sortedRecentChat.slice(firstUserIdx);

    const conversationHistory: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = [];
    for (const m of trimmedHistory) {
      const role: 'user' | 'model' = m.role === 'assistant' ? 'model' : 'user';
      const last = conversationHistory[conversationHistory.length - 1];
      if (last && last.role === role) {
        last.parts[0].text = `${last.parts[0].text}\n\n${m.content}`;
      } else {
        conversationHistory.push({ role, parts: [{ text: m.content }] });
      }
    }

    const contents = [...conversationHistory];
    const lastTurn = contents[contents.length - 1];
    if (lastTurn && lastTurn.role === 'user') {
      lastTurn.parts[0].text = `${lastTurn.parts[0].text}\n\n${message.trim()}`;
    } else {
      contents.push({ role: 'user', parts: [{ text: message.trim() }] });
    }

    const geminiModel = (Deno.env.get('GEMINI_MODEL') ?? '').trim() || DEFAULT_GEMINI_MODEL;
    const fallbackModel = (Deno.env.get('GEMINI_FALLBACK_MODEL') ?? '').trim() || null;

    const requestBody = JSON.stringify({
      system_instruction: { parts: [{ text: systemInstruction }] },
      contents,
    });

    const callGeminiModel = (model: string) =>
      fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${geminiApiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: requestBody,
        },
      );

    let geminiResponse = await callGeminiModel(geminiModel);
    let lastErrorStatus = geminiResponse.status;
    let lastErrorText = '';

    for (let attempt = 0; attempt < GEMINI_RETRY_BACKOFF_MS.length; attempt += 1) {
      if (geminiResponse.ok || !RETRYABLE_GEMINI_STATUSES.has(geminiResponse.status)) {
        break;
      }
      lastErrorStatus = geminiResponse.status;
      lastErrorText = await geminiResponse.text();
      await sleep(GEMINI_RETRY_BACKOFF_MS[attempt]);
      geminiResponse = await callGeminiModel(geminiModel);
    }

    if (!geminiResponse.ok) {
      lastErrorStatus = geminiResponse.status;
      lastErrorText = await geminiResponse.text();

      if (fallbackModel && fallbackModel !== geminiModel) {
        console.error(
          `[tax-assistant] Primary model "${geminiModel}" failed (HTTP ${lastErrorStatus}); attempting fallback model "${fallbackModel}". Raw error:`,
          lastErrorText,
        );
        geminiResponse = await callGeminiModel(fallbackModel);
        if (!geminiResponse.ok) {
          lastErrorStatus = geminiResponse.status;
          lastErrorText = await geminiResponse.text();
        }
      }
    }

    if (!geminiResponse.ok) {
      console.error(
        `[tax-assistant] Gemini request failed (HTTP ${lastErrorStatus}):`,
        lastErrorText,
      );
      return new Response(JSON.stringify({ error: FRIENDLY_BUSY_ERROR }), {
        status: 502,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const geminiJson = await geminiResponse.json();
    const replyText =
      geminiJson?.candidates?.[0]?.content?.parts?.[0]?.text ??
      'I could not generate a response right now. Please try again.';

    const matchedCitations = CURATED_CRA_REFERENCES.filter((ref) => {
      const combined = `${message} ${replyText}`.toLowerCase();
      return (
        combined.includes(ref.title.toLowerCase().split(' ')[0]) ||
        (ref.id === 'cra-t4' && combined.includes('t4')) ||
        (ref.id === 'cra-rrsp' && combined.includes('rrsp')) ||
        (ref.id === 'cra-home-office' && (combined.includes('home office') || combined.includes('t2200'))) ||
        (ref.id === 'cra-gst-hst' && (combined.includes('gst') || combined.includes('hst'))) ||
        (ref.id === 'cra-deadlines' && (combined.includes('deadline') || combined.includes('april'))) ||
        (ref.id === 'cra-business-expenses' && (combined.includes('expense') || combined.includes('t2125'))) ||
        (ref.id === 'cra-meals-entertainment' &&
          (combined.includes('meal') || combined.includes('entertainment') || combined.includes('client meeting')))
      );
    });

    // Save both turns to user's private chat history (assistant 1ms after user for deterministic ordering)
    const userCreatedAtMs = Date.now();
    const userCreatedAt = new Date(userCreatedAtMs).toISOString();
    const assistantCreatedAt = new Date(userCreatedAtMs + 1).toISOString();

    await userClient.from('chat_messages').insert([
      { user_id: user.id, role: 'user', content: message.trim(), citations: [], created_at: userCreatedAt },
      { user_id: user.id, role: 'assistant', content: replyText, citations: matchedCitations, created_at: assistantCreatedAt },
    ]);

    return new Response(
      JSON.stringify({ reply: replyText, citations: matchedCitations, contextSummary }),
      {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      },
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'Unexpected assistant error.' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  }
});
