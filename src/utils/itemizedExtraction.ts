import type {
  DocumentExtraction,
  DocumentType,
  ExtractedLineItem,
  InvoicePaymentStatus,
  TaxBreakdownItem,
} from '../types';

export interface ItemizedExtractionState {
  lineItems: ExtractedLineItem[];
  subtotal: number | null;
  taxAmount: number | null;
  taxBreakdown: TaxBreakdownItem[];
  currency: string | null;
}

export interface InvoiceDetailsState {
  invoiceNumber: string | null;
  customerName: string | null;
  issueDate: string | null;
  dueDate: string | null;
  paymentStatus: InvoicePaymentStatus;
  amountPaid: number | null;
  balanceDue: number | null;
  paymentRecordedAt: string | null;
}

export interface ItemizedValidationResult {
  itemsSum: number | null;
  itemsWithTotalCount: number;
  taxBreakdownSum: number | null;
  effectiveTax: number | null;
  computedGrandTotal: number | null;
  lineIssues: Record<string, string[]>;
  warnings: string[];
  hasDiscrepancies: boolean;
  hasMissingData: boolean;
  isReconciled: boolean;
}

export function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

export function parseOptionalNonNegativeNumber(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const num =
    typeof raw === 'number'
      ? raw
      : typeof raw === 'string'
        ? Number(raw.replace(/[,$\s]/g, '').trim())
        : NaN;
  if (!Number.isFinite(num) || num < 0) return null;
  return roundMoney(num);
}

export function parseOptionalPositiveQuantity(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const num =
    typeof raw === 'number'
      ? raw
      : typeof raw === 'string'
        ? Number(raw.replace(/[,\s]/g, '').trim())
        : NaN;
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.round(num * 1000) / 1000;
}

export function normalizeLineItems(raw: unknown): ExtractedLineItem[] {
  if (!Array.isArray(raw)) return [];
  const items: ExtractedLineItem[] = [];

  for (let i = 0; i < raw.length; i++) {
    const entry = raw[i];
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, unknown>;
    const itemName = typeof rec.item_name === 'string' ? rec.item_name.trim() : '';
    const quantity = parseOptionalPositiveQuantity(rec.quantity);
    const unitPrice = parseOptionalNonNegativeNumber(rec.unit_price);
    const lineTotal = parseOptionalNonNegativeNumber(rec.line_total);

    if (!itemName && quantity === null && unitPrice === null && lineTotal === null) {
      continue;
    }

    items.push({
      id: typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim() : `item-${i + 1}`,
      item_name: itemName,
      quantity,
      unit_price: unitPrice,
      line_total: lineTotal,
      uncertain: Boolean(rec.uncertain),
    });
  }

  return items;
}

export function normalizeTaxBreakdown(raw: unknown): TaxBreakdownItem[] {
  if (!Array.isArray(raw)) return [];
  const taxes: TaxBreakdownItem[] = [];

  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, unknown>;
    const label = typeof rec.label === 'string' ? rec.label.trim() : '';
    const ratePercent = parseOptionalNonNegativeNumber(rec.rate_percent);
    const amount = parseOptionalNonNegativeNumber(rec.amount);

    if (!label && ratePercent === null && amount === null) continue;
    taxes.push({
      label: label || 'Tax',
      rate_percent: ratePercent,
      amount,
    });
  }

  return taxes;
}

/**
 * Reads itemized details from dedicated columns first, falling back cleanly to
 * `raw_ai_payload.fields` so pre-migration and post-migration rows both work seamlessly.
 */
export function extractItemizedDetails(ext: DocumentExtraction | null): ItemizedExtractionState {
  if (!ext) {
    return {
      lineItems: [],
      subtotal: null,
      taxAmount: null,
      taxBreakdown: [],
      currency: null,
    };
  }

  const rawPayload = ext.raw_ai_payload && typeof ext.raw_ai_payload === 'object' ? ext.raw_ai_payload : null;
  const rawFields =
    rawPayload && rawPayload.fields && typeof rawPayload.fields === 'object'
      ? (rawPayload.fields as Record<string, unknown>)
      : null;

  const colItems = normalizeLineItems(ext.line_items);
  const rawItems = normalizeLineItems(rawFields?.line_items);
  const lineItems = colItems.length > 0 ? colItems : rawItems;

  const colTaxBreakdown = normalizeTaxBreakdown(ext.suggested_tax_breakdown);
  const rawTaxBreakdown = normalizeTaxBreakdown(rawFields?.tax_breakdown);
  const taxBreakdown = colTaxBreakdown.length > 0 ? colTaxBreakdown : rawTaxBreakdown;

  const subtotal =
    ext.suggested_subtotal !== undefined && ext.suggested_subtotal !== null
      ? parseOptionalNonNegativeNumber(ext.suggested_subtotal)
      : parseOptionalNonNegativeNumber(rawFields?.subtotal);

  const taxAmount =
    ext.suggested_tax_amount !== undefined && ext.suggested_tax_amount !== null
      ? parseOptionalNonNegativeNumber(ext.suggested_tax_amount)
      : parseOptionalNonNegativeNumber(rawFields?.tax);

  const rawCurrency = ext.suggested_currency ?? (typeof rawFields?.currency === 'string' ? rawFields.currency : null);
  const currency =
    typeof rawCurrency === 'string' && /^[A-Z]{3}$/.test(rawCurrency.trim().toUpperCase())
      ? rawCurrency.trim().toUpperCase()
      : null;

  return {
    lineItems,
    subtotal,
    taxAmount,
    taxBreakdown,
    currency,
  };
}

export function normalizeInvoicePaymentStatus(raw: unknown): InvoicePaymentStatus | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (cleaned === 'unpaid' || cleaned === 'due' || cleaned === 'open' || cleaned === 'overdue') {
    return 'unpaid';
  }
  if (cleaned === 'partially_paid' || cleaned === 'partial') {
    return 'partially_paid';
  }
  if (cleaned === 'paid' || cleaned === 'paid_in_full' || cleaned === 'settled') {
    return 'paid';
  }
  if (cleaned === 'unknown') {
    return 'unknown';
  }
  return null;
}

function normalizeIsoDateString(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? trimmed : null;
}

/**
 * Reads invoice-specific fields from dedicated columns first, falling back cleanly
 * to `raw_ai_payload.fields`. Never assumes an invoice is paid; defaults to `'unknown'`.
 */
export function extractInvoiceDetails(ext: DocumentExtraction | null): InvoiceDetailsState {
  if (!ext) {
    return {
      invoiceNumber: null,
      customerName: null,
      issueDate: null,
      dueDate: null,
      paymentStatus: 'unknown',
      amountPaid: null,
      balanceDue: null,
      paymentRecordedAt: null,
    };
  }

  const rawPayload = ext.raw_ai_payload && typeof ext.raw_ai_payload === 'object' ? ext.raw_ai_payload : null;
  const rawFields =
    rawPayload && rawPayload.fields && typeof rawPayload.fields === 'object'
      ? (rawPayload.fields as Record<string, unknown>)
      : null;

  const colInvNo = typeof ext.invoice_number === 'string' ? ext.invoice_number.trim() : '';
  const rawInvNo = typeof rawFields?.invoice_number === 'string' ? rawFields.invoice_number.trim() : '';
  const invoiceNumber = colInvNo || rawInvNo || null;

  const colCustomer = typeof ext.customer_name === 'string' ? ext.customer_name.trim() : '';
  const rawCustomer = typeof rawFields?.customer_name === 'string' ? rawFields.customer_name.trim() : '';
  const customerName = colCustomer || rawCustomer || null;

  const issueDate =
    normalizeIsoDateString(ext.issue_date) ??
    normalizeIsoDateString(rawFields?.issue_date) ??
    normalizeIsoDateString(ext.suggested_date) ??
    normalizeIsoDateString(rawFields?.date);

  const dueDate =
    normalizeIsoDateString(ext.due_date) ?? normalizeIsoDateString(rawFields?.due_date);

  const paymentStatus =
    normalizeInvoicePaymentStatus(ext.payment_status) ??
    normalizeInvoicePaymentStatus(rawFields?.payment_status) ??
    'unknown';

  const amountPaid =
    ext.amount_paid !== undefined && ext.amount_paid !== null
      ? parseOptionalNonNegativeNumber(ext.amount_paid)
      : parseOptionalNonNegativeNumber(rawFields?.amount_paid);

  const balanceDue =
    ext.balance_due !== undefined && ext.balance_due !== null
      ? parseOptionalNonNegativeNumber(ext.balance_due)
      : parseOptionalNonNegativeNumber(rawFields?.balance_due);

  return {
    invoiceNumber,
    customerName,
    issueDate,
    dueDate,
    paymentStatus,
    amountPaid,
    balanceDue,
    paymentRecordedAt: typeof ext.payment_recorded_at === 'string' ? ext.payment_recorded_at : null,
  };
}

/**
 * Validates itemized calculations strictly without ever inventing missing values.
 */
export function validateItemizedDetails(params: {
  documentType: DocumentType;
  lineItems: ExtractedLineItem[];
  subtotal: number | null;
  taxAmount: number | null;
  taxBreakdown: TaxBreakdownItem[];
  grandTotal: number | null;
  currency: string | null;
  t?: (key: string, opts?: Record<string, unknown>) => string;
  formatAmount?: (val: number) => string;
}): ItemizedValidationResult {
  const {
    documentType,
    lineItems,
    subtotal,
    taxAmount,
    taxBreakdown,
    grandTotal,
    currency,
    t,
    formatAmount,
  } = params;
  const fmt = (val: number) => (formatAmount ? formatAmount(val) : `$${val.toFixed(2)}`);
  const lineIssues: Record<string, string[]> = {};
  const warnings: string[] = [];
  let hasDiscrepancies = false;
  let hasMissingData = false;

  const supportsItems = documentType === 'receipt' || documentType === 'invoice' || documentType === 'other';

  let itemsSumAcc = 0;
  let itemsWithTotalCount = 0;
  let missingItemNameCount = 0;
  let missingLineAmountCount = 0;
  let lineMathMismatchCount = 0;

  for (let i = 0; i < lineItems.length; i++) {
    const item = lineItems[i];
    const rowIssues: string[] = [];

    if (!item.item_name.trim()) {
      rowIssues.push(t ? t('documentsPage.itemized.validation.missingItemName') : 'Missing item name');
      missingItemNameCount++;
      hasMissingData = true;
    }

    if (item.line_total === null) {
      rowIssues.push(t ? t('documentsPage.itemized.validation.missingLineTotal') : 'Missing line total');
      missingLineAmountCount++;
      hasMissingData = true;
    } else {
      itemsSumAcc += item.line_total;
      itemsWithTotalCount++;
    }

    if (item.quantity === null || item.unit_price === null) {
      if (item.quantity === null && item.unit_price !== null) {
        rowIssues.push(t ? t('documentsPage.itemized.validation.missingQuantity') : 'Missing quantity');
        hasMissingData = true;
      } else if (item.unit_price === null && item.quantity !== null) {
        rowIssues.push(t ? t('documentsPage.itemized.validation.missingUnitPrice') : 'Missing unit price');
        hasMissingData = true;
      }
    } else if (item.line_total !== null) {
      const expectedLineTotal = roundMoney(item.quantity * item.unit_price);
      if (Math.abs(expectedLineTotal - item.line_total) > 0.02) {
        rowIssues.push(
          t
            ? t('documentsPage.itemized.validation.qtyPriceMismatch', {
                expected: fmt(expectedLineTotal),
                actual: fmt(item.line_total),
              })
            : `Qty × Unit Price (${expectedLineTotal.toFixed(2)}) ≠ Line Total (${item.line_total.toFixed(2)})`,
        );
        lineMathMismatchCount++;
        hasDiscrepancies = true;
      }
    }

    if (item.uncertain && rowIssues.length === 0) {
      rowIssues.push(
        t
          ? t('documentsPage.itemized.validation.flaggedUncertain')
          : 'Flagged as uncertain by AI — verify against document',
      );
      hasMissingData = true;
    }

    if (rowIssues.length > 0) {
      lineIssues[item.id] = rowIssues;
    }
  }

  const itemsSum = itemsWithTotalCount > 0 ? roundMoney(itemsSumAcc) : null;

  let taxBreakdownSumAcc = 0;
  let taxRowsWithAmount = 0;
  let missingTaxRowAmount = 0;
  for (const taxRow of taxBreakdown) {
    if (taxRow.amount === null) {
      missingTaxRowAmount++;
      hasMissingData = true;
    } else {
      taxBreakdownSumAcc += taxRow.amount;
      taxRowsWithAmount++;
    }
  }
  const taxBreakdownSum = taxRowsWithAmount > 0 ? roundMoney(taxBreakdownSumAcc) : null;
  const effectiveTax = taxAmount !== null ? taxAmount : taxBreakdownSum;

  if (supportsItems) {
    if (lineItems.length === 0 && (grandTotal !== null || subtotal !== null)) {
      warnings.push(
        t
          ? t('documentsPage.itemized.validation.noItemsExtracted')
          : 'No individual line items were extracted. Verify whether the document is itemized or add missing items manually.',
      );
      hasMissingData = true;
    }

    if (missingItemNameCount > 0) {
      warnings.push(
        t
          ? t('documentsPage.itemized.validation.missingItemNameSummary', {
              count: missingItemNameCount,
            })
          : `${missingItemNameCount} line item(s) are missing an item name — enter the exact printed description.`,
      );
    }

    if (missingLineAmountCount > 0) {
      warnings.push(
        t
          ? t('documentsPage.itemized.validation.missingLineAmountSummary', {
              count: missingLineAmountCount,
            })
          : `${missingLineAmountCount} line item(s) are missing a line total. Missing amounts are intentionally left blank rather than guessed.`,
      );
    }

    if (lineMathMismatchCount > 0) {
      warnings.push(
        t
          ? t('documentsPage.itemized.validation.lineMathMismatchSummary', {
              count: lineMathMismatchCount,
            })
          : `${lineMathMismatchCount} line item(s) have a quantity × unit price mismatch against the line total.`,
      );
    }

    // Compare sum of line totals against receipt subtotal
    if (itemsSum !== null && subtotal !== null) {
      const diff = roundMoney(subtotal - itemsSum);
      if (Math.abs(diff) > 0.05) {
        warnings.push(
          t
            ? t('documentsPage.itemized.validation.itemsSumDiffersSubtotal', {
                itemsSum: fmt(itemsSum),
                subtotal: fmt(subtotal),
                diff: fmt(Math.abs(diff)),
              })
            : `Line items sum ($${itemsSum.toFixed(2)}) differs from subtotal ($${subtotal.toFixed(2)}) by $${Math.abs(diff).toFixed(2)} — check for missing items, discounts, or fees.`,
        );
        hasDiscrepancies = true;
      }
    }

    // Compare tax breakdown sum against total tax
    if (taxBreakdownSum !== null && taxAmount !== null) {
      const taxDiff = roundMoney(taxAmount - taxBreakdownSum);
      if (Math.abs(taxDiff) > 0.03) {
        warnings.push(
          t
            ? t('documentsPage.itemized.validation.taxBreakdownDiffersTax', {
                breakdownSum: fmt(taxBreakdownSum),
                taxAmount: fmt(taxAmount),
              })
            : `Tax breakdown sum ($${taxBreakdownSum.toFixed(2)}) differs from total tax ($${taxAmount.toFixed(2)}).`,
        );
        hasDiscrepancies = true;
      }
    }

    if (missingTaxRowAmount > 0) {
      warnings.push(
        t
          ? t('documentsPage.itemized.validation.missingTaxRowAmount', {
              count: missingTaxRowAmount,
            })
          : `${missingTaxRowAmount} tax breakdown row(s) are missing an amount.`,
      );
    }

    // Compare subtotal + tax against grand total
    const baseForTotal = subtotal !== null ? subtotal : itemsSum;
    if (baseForTotal !== null && effectiveTax !== null && grandTotal !== null) {
      const expectedTotal = roundMoney(baseForTotal + effectiveTax);
      const totalDiff = roundMoney(grandTotal - expectedTotal);
      if (Math.abs(totalDiff) > 0.05) {
        const baseLabel =
          subtotal !== null
            ? t
              ? t('documentsPage.itemized.subtotalLabel')
              : 'Subtotal'
            : t
              ? t('documentsPage.itemized.itemsSum')
              : 'Items sum';
        warnings.push(
          t
            ? t('documentsPage.itemized.validation.subtotalPlusTaxDiffersTotal', {
                baseLabel,
                baseAmount: fmt(baseForTotal),
                taxAmount: fmt(effectiveTax),
                expected: fmt(expectedTotal),
                grandTotal: fmt(grandTotal),
                diff: fmt(Math.abs(totalDiff)),
              })
            : `${subtotal !== null ? 'Subtotal' : 'Items sum'} ($${baseForTotal.toFixed(2)}) + Tax ($${effectiveTax.toFixed(2)}) = $${expectedTotal.toFixed(2)}, which differs from Grand Total ($${grandTotal.toFixed(2)}) by $${Math.abs(totalDiff).toFixed(2)}.`,
        );
        hasDiscrepancies = true;
      }
    } else if (
      subtotal !== null &&
      effectiveTax === null &&
      grandTotal !== null &&
      Math.abs(grandTotal - subtotal) > 0.05
    ) {
      warnings.push(
        t
          ? t('documentsPage.itemized.validation.totalDiffersSubtotalMissingTax', {
              grandTotal: fmt(grandTotal),
              subtotal: fmt(subtotal),
              diff: fmt(Math.abs(grandTotal - subtotal)),
            })
          : `Grand Total ($${grandTotal.toFixed(2)}) differs from Subtotal ($${subtotal.toFixed(2)}) by $${Math.abs(grandTotal - subtotal).toFixed(2)}, but tax amount is missing.`,
      );
      hasMissingData = true;
    }

    if (currency && currency !== 'CAD') {
      warnings.push(
        t
          ? t('documentsPage.itemized.validation.nonCadCurrency', { currency })
          : `Document currency is ${currency}. Confirm the CAD equivalent grand total before saving to your Canadian ledger.`,
      );
    }
  }

  const baseForComputed = subtotal !== null ? subtotal : itemsSum;
  const computedGrandTotal =
    baseForComputed !== null
      ? roundMoney(baseForComputed + (effectiveTax ?? 0))
      : null;

  const isReconciled =
    supportsItems &&
    lineItems.length > 0 &&
    !hasDiscrepancies &&
    !hasMissingData &&
    grandTotal !== null &&
    itemsSum !== null &&
    (subtotal === null || Math.abs(itemsSum - subtotal) <= 0.05) &&
    (effectiveTax === null ||
      Math.abs(roundMoney((subtotal ?? itemsSum) + effectiveTax) - grandTotal) <= 0.05);

  return {
    itemsSum,
    itemsWithTotalCount,
    taxBreakdownSum,
    effectiveTax,
    computedGrandTotal,
    lineIssues,
    warnings,
    hasDiscrepancies,
    hasMissingData,
    isReconciled,
  };
}
