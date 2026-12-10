import type {
  Appointment,
  FinancialDocument,
  PortalNotification,
  Transaction,
} from '../types';
import type { PennyMood } from '../components/shared/PennyMascot';
import { formatCAD, formatShortDate, isAppointmentPast, isDeductionCreditTransaction } from './finance';

export interface PennyInsight {
  id: string;
  mood: PennyMood;
  title: string;
  message: string;
  actionLabel?: string;
  targetSection?: string;
}

/**
 * Generates grounded, verifiable Penny Insights strictly from actual database records.
 * Never fabricates trends, percentages, tax refunds, or projections when data is absent.
 */
export function generatePennyInsights(params: {
  transactions: Transaction[];
  documents: FinancialDocument[];
  appointments: Appointment[];
  notifications: PortalNotification[];
}): PennyInsight[] {
  const { transactions, documents, appointments, notifications } = params;
  const insights: PennyInsight[] = [];

  // 1. Missing document requests awaiting client attention
  const openDocRequests = notifications.filter(
    (n) => n.type === 'missing_document_request' && !n.is_read,
  );
  if (openDocRequests.length > 0) {
    insights.push({
      id: 'insight-missing-docs',
      mood: 'concerned',
      title: 'Advisor document request',
      message: `You have ${openDocRequests.length} document request${
        openDocRequests.length === 1 ? '' : 's'
      } awaiting attention (${openDocRequests[0].title.replace(/^Missing Document Request:\s*/i, '')}).`,
      actionLabel: 'Open Documents',
      targetSection: 'documents',
    });
  }

  // 2. Documents awaiting review or AI extraction
  const reviewPendingDocs = documents.filter((d) => d.status === 'Review Required');
  const uploadedOnlyDocs = documents.filter((d) => d.status === 'Uploaded');
  if (reviewPendingDocs.length > 0) {
    insights.push({
      id: 'insight-doc-review',
      mood: 'helpful',
      title: 'Extracted details ready to confirm',
      message: `I've found suggested details for ${reviewPendingDocs.length} uploaded document${
        reviewPendingDocs.length === 1 ? '' : 's'
      }. Review the line items and click Confirm & Save to complete your financial records.`,
      actionLabel: 'Review Documents',
      targetSection: 'documents',
    });
  } else if (uploadedOnlyDocs.length > 0) {
    insights.push({
      id: 'insight-doc-extract',
      mood: 'helpful',
      title: 'Documents ready for extraction',
      message: `${uploadedOnlyDocs.length} uploaded file${
        uploadedOnlyDocs.length === 1 ? ' is' : 's are'
      } stored in your vault and ready for AI detail extraction.`,
      actionLabel: 'Open Vault',
      targetSection: 'documents',
    });
  }

  // 3. Real month-over-month spending comparison (only when >= 2 distinct expense months exist)
  const expenses = transactions.filter(
    (t) => t.type === 'expense' && !isDeductionCreditTransaction(t),
  );
  const monthsDesc = Array.from(new Set(expenses.map((t) => t.transaction_date.slice(0, 7)))).sort((a, b) =>
    b.localeCompare(a),
  );

  if (monthsDesc.length >= 2) {
    const latestMonth = monthsDesc[0];
    const priorMonth = monthsDesc[1];
    const latestExpenses = expenses.filter((t) => t.transaction_date.startsWith(latestMonth));
    const priorExpenses = expenses.filter((t) => t.transaction_date.startsWith(priorMonth));

    const latestByCat = new Map<string, number>();
    const priorByCat = new Map<string, number>();
    for (const tx of latestExpenses) {
      latestByCat.set(tx.category, (latestByCat.get(tx.category) ?? 0) + Number(tx.amount));
    }
    for (const tx of priorExpenses) {
      priorByCat.set(tx.category, (priorByCat.get(tx.category) ?? 0) + Number(tx.amount));
    }

    // Look for a shared category that increased or the largest category in the latest recorded month
    let highestIncrease: { category: string; latest: number; prior: number } | null = null;
    for (const [cat, latestTotal] of latestByCat.entries()) {
      const priorTotal = priorByCat.get(cat) ?? 0;
      if (priorTotal > 0 && latestTotal > priorTotal) {
        if (!highestIncrease || latestTotal - priorTotal > highestIncrease.latest - highestIncrease.prior) {
          highestIncrease = { category: cat, latest: latestTotal, prior: priorTotal };
        }
      }
    }

    if (highestIncrease) {
      insights.push({
        id: 'insight-cat-increase',
        mood: 'thinking',
        title: `${highestIncrease.category} spending increased`,
        message: `Your recorded spending on ${highestIncrease.category} rose from ${formatCAD(
          highestIncrease.prior,
        )} (${priorMonth}) to ${formatCAD(highestIncrease.latest)} (${latestMonth}). Would you like to review those transactions?`,
        actionLabel: 'Review Transactions',
        targetSection: 'transactions',
      });
    } else {
      const latestTotal = latestExpenses.reduce((s, t) => s + Number(t.amount), 0);
      const priorTotal = priorExpenses.reduce((s, t) => s + Number(t.amount), 0);
      if (latestTotal > 0 && priorTotal > 0) {
        const diff = latestTotal - priorTotal;
        insights.push({
          id: 'insight-monthly-compare',
          mood: diff > 0 ? 'thinking' : 'happy',
          title: 'Monthly expense comparison',
          message:
            diff > 0
              ? `Recorded expenses in ${latestMonth} (${formatCAD(latestTotal)}) are ${formatCAD(
                  diff,
                )} higher than in ${priorMonth} (${formatCAD(priorTotal)}).`
              : `Recorded expenses in ${latestMonth} (${formatCAD(latestTotal)}) are ${formatCAD(
                  Math.abs(diff),
                )} lower than in ${priorMonth} (${formatCAD(priorTotal)}).`,
          actionLabel: 'View Ledger',
          targetSection: 'transactions',
        });
      }
    }
  }

  // 4. Unverified transactions notice
  const unverified = transactions.filter((t) => t.status === 'recorded');
  if (unverified.length > 0) {
    const unverifiedTotal = unverified.reduce((sum, t) => sum + Number(t.amount), 0);
    insights.push({
      id: 'insight-unverified',
      mood: 'thinking',
      title: 'Optional CPA tax verification available',
      message: `${unverified.length} client-recorded transaction${
        unverified.length === 1 ? '' : 's'
      } totalling ${formatCAD(unverifiedTotal)} are saved in your ledger. Optional CPA verification remains separate for professionally verified tax reports.`,
      actionLabel: 'Check Reports',
      targetSection: 'reports',
    });
  }

  // 5. Upcoming confirmed consultation
  const confirmedApt = appointments
    .filter((a) => a.status === 'Confirmed' && !isAppointmentPast(a))
    .sort((a, b) => `${a.appointment_date} ${a.start_time}`.localeCompare(`${b.appointment_date} ${b.start_time}`))[0];
  if (confirmedApt) {
    insights.push({
      id: 'insight-apt-confirmed',
      mood: 'celebrating',
      title: 'Consultation confirmed',
      message: `Your tax review session is confirmed for ${formatShortDate(
        confirmedApt.appointment_date,
      )} at ${confirmedApt.start_time}.`,
      actionLabel: 'View Appointments',
      targetSection: 'appointments',
    });
  }

  // 6. Empty account state
  if (transactions.length === 0) {
    insights.push({
      id: 'insight-empty',
      mood: 'helpful',
      title: 'Ready to begin your ledger',
      message: "Let's add your first transaction so I can organize your monthly trends and category summaries.",
      actionLabel: 'Add Transaction',
      targetSection: 'transactions',
    });
  }

  return insights.slice(0, 4);
}
