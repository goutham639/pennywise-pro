import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Plus,
  ReceiptText,
  Trash2,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type {
  DocumentType,
  ExtractedLineItem,
  InvoicePaymentStatus,
  TaxBreakdownItem,
} from '../../types';
import { formatMoney } from '../../utils/finance';
import {
  parseOptionalNonNegativeNumber,
  parseOptionalPositiveQuantity,
  validateItemizedDetails,
} from '../../utils/itemizedExtraction';

interface ItemizedReceiptEditorProps {
  documentType: DocumentType;
  paymentStatus?: InvoicePaymentStatus | null;
  lineItems: ExtractedLineItem[];
  subtotal: string;
  taxAmount: string;
  taxBreakdown: TaxBreakdownItem[];
  grandTotal: string;
  currency: string;
  readOnly?: boolean;
  onLineItemsChange: (items: ExtractedLineItem[]) => void;
  onSubtotalChange: (val: string) => void;
  onTaxAmountChange: (val: string) => void;
  onTaxBreakdownChange: (items: TaxBreakdownItem[]) => void;
  onGrandTotalChange: (val: string) => void;
  onCurrencyChange: (val: string) => void;
}

export function ItemizedReceiptEditor({
  documentType,
  paymentStatus,
  lineItems,
  subtotal,
  taxAmount,
  taxBreakdown,
  grandTotal,
  currency,
  readOnly = false,
  onLineItemsChange,
  onSubtotalChange,
  onTaxAmountChange,
  onTaxBreakdownChange,
  onGrandTotalChange,
  onCurrencyChange,
}: ItemizedReceiptEditorProps) {
  const { t, i18n } = useTranslation();
  const parsedSubtotal = parseOptionalNonNegativeNumber(subtotal);
  const parsedTaxAmount = parseOptionalNonNegativeNumber(taxAmount);
  const parsedGrandTotal = parseOptionalNonNegativeNumber(grandTotal);
  const normalizedCurrency = currency.trim().toUpperCase() || null;
  const currencyLabel = normalizedCurrency || 'CAD';

  const formatAmount = (val: number) => {
    if (currencyLabel === 'CAD') return formatMoney(val);
    const locale = i18n.language?.startsWith('fr') ? 'fr-CA' : 'en-CA';
    try {
      return new Intl.NumberFormat(locale, {
        style: 'currency',
        currency: currencyLabel,
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }).format(val);
    } catch {
      return `${formatMoney(val)} (${currencyLabel})`;
    }
  };

  const validation = validateItemizedDetails({
    documentType,
    lineItems,
    subtotal: parsedSubtotal,
    taxAmount: parsedTaxAmount,
    taxBreakdown,
    grandTotal: parsedGrandTotal,
    currency: normalizedCurrency,
    t: (key, opts) => (opts ? String(t(key, opts)) : String(t(key))),
    formatAmount,
  });

  const handleAddLineItem = () => {
    const nextItem: ExtractedLineItem = {
      id: `item-${Date.now()}-${lineItems.length + 1}`,
      item_name: '',
      quantity: null,
      unit_price: null,
      line_total: null,
      uncertain: false,
    };
    onLineItemsChange([...lineItems, nextItem]);
  };

  const handleUpdateLineItem = (
    id: string,
    field: 'item_name' | 'quantity' | 'unit_price' | 'line_total',
    rawValue: string,
  ) => {
    const updated = lineItems.map((item) => {
      if (item.id !== id) return item;
      if (field === 'item_name') {
        return { ...item, item_name: rawValue, uncertain: false };
      }
      if (field === 'quantity') {
        return {
          ...item,
          quantity: rawValue.trim() === '' ? null : parseOptionalPositiveQuantity(rawValue),
          uncertain: false,
        };
      }
      return {
        ...item,
        [field]: rawValue.trim() === '' ? null : parseOptionalNonNegativeNumber(rawValue),
        uncertain: false,
      };
    });
    onLineItemsChange(updated);
  };

  const handleRemoveLineItem = (id: string) => {
    onLineItemsChange(lineItems.filter((item) => item.id !== id));
  };

  const handleAddTaxRow = () => {
    onTaxBreakdownChange([
      ...taxBreakdown,
      { label: t('documentsPage.itemized.gstHstLabel'), rate_percent: null, amount: null },
    ]);
  };

  const handleUpdateTaxRow = (
    index: number,
    field: 'label' | 'rate_percent' | 'amount',
    rawValue: string,
  ) => {
    const next = taxBreakdown.map((row, i) => {
      if (i !== index) return row;
      if (field === 'label') return { ...row, label: rawValue };
      return {
        ...row,
        [field]: rawValue.trim() === '' ? null : parseOptionalNonNegativeNumber(rawValue),
      };
    });
    onTaxBreakdownChange(next);
  };

  const handleRemoveTaxRow = (index: number) => {
    onTaxBreakdownChange(taxBreakdown.filter((_, i) => i !== index));
  };

  return (
    <div className="space-y-4 rounded-2xl border border-[#E5E1D8] bg-[#FAF8F4]/70 p-4 dark:border-[#243E37] dark:bg-[#0F1E1A]/80">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ReceiptText className="h-4 w-4 text-[#173D35] dark:text-[#D9B66F]" />
          <h3 className="font-display text-sm font-semibold text-[#173D35] dark:text-[#F4F2EC]">
            {t('documentsPage.itemized.headingWithCount', { count: lineItems.length })}
          </h3>
        </div>
        {!readOnly && (
          <button
            type="button"
            onClick={handleAddLineItem}
            className="inline-flex items-center gap-1 rounded-lg border border-[#D8D3C8] bg-white px-2.5 py-1 text-xs font-medium text-[#173D35] transition-colors hover:bg-[#F3EFE6] dark:border-[#2B473F] dark:bg-[#132420] dark:text-[#F4F2EC] dark:hover:bg-[#1B332D]"
          >
            <Plus className="h-3.5 w-3.5" />
            {t('documentsPage.itemized.addItem')}
          </button>
        )}
      </div>

      {/* Live Calculation & Discrepancy Banner */}
      {validation.warnings.length > 0 ? (
        <div
          role="status"
          className="rounded-xl border border-[#E7C697] bg-[#FDF6EA] p-3 text-xs text-[#7A4A10] dark:border-[#634822] dark:bg-[#2A2013] dark:text-[#F2C98A]"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#B86E14] dark:text-[#F2C98A]" />
            <div className="space-y-1">
              <p className="font-semibold">
                {validation.hasDiscrepancies
                  ? t('documentsPage.itemized.discrepancyTitle')
                  : t('documentsPage.itemized.missingTitle')}
              </p>
              <ul className="list-disc space-y-0.5 pl-4">
                {validation.warnings.map((w, idx) => (
                  <li key={idx}>{w}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      ) : validation.isReconciled ? (
        <div className="flex items-center gap-2 rounded-xl border border-[#CBE0CE] bg-[#EFF7F0] px-3 py-2 text-xs text-[#1B513D] dark:border-[#244E3D] dark:bg-[#122B22] dark:text-[#9FD6B9]">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{t('documentsPage.itemized.reconciledDesc')}</span>
        </div>
      ) : null}

      {/* Editable Line Items Table */}
      <div className="overflow-x-auto rounded-xl border border-[#E5E1D8] bg-white dark:border-[#223A34] dark:bg-[#132420]">
        {lineItems.length === 0 ? (
          <div className="px-4 py-6 text-center text-xs text-[#6B7671] dark:text-[#9AA9A2]">
            {t('documentsPage.itemized.emptyItems')}{' '}
            {!readOnly && (
              <button
                type="button"
                onClick={handleAddLineItem}
                className="font-semibold text-[#173D35] underline underline-offset-2 hover:text-[#1F5146] dark:text-[#D9B66F]"
              >
                {t('documentsPage.itemized.addManually')}
              </button>
            )}
          </div>
        ) : (
          <table className="w-full min-w-[540px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#EFECE3] bg-[#FAF8F4] text-[11px] font-semibold uppercase tracking-wide text-[#56615C] dark:border-[#1E352F] dark:bg-[#0E1C18] dark:text-[#A5B9A5]">
                <th className="px-3 py-2.5">{t('documentsPage.itemized.columns.itemName')}</th>
                <th className="w-20 px-2 py-2.5 text-right">{t('documentsPage.itemized.columns.qty')}</th>
                <th className="w-28 px-2 py-2.5 text-right">{t('documentsPage.itemized.columns.unitPrice')}</th>
                <th className="w-28 px-2 py-2.5 text-right">{t('documentsPage.itemized.columns.lineTotal')}</th>
                {!readOnly && <th className="w-10 px-2 py-2.5 text-center"> </th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F2EFE8] dark:divide-[#1B312B]">
              {lineItems.map((item) => {
                const rowIssues = validation.lineIssues[item.id] ?? [];
                const hasIssue = rowIssues.length > 0;
                return (
                  <React.Fragment key={item.id}>
                    <tr
                      className={
                        hasIssue
                          ? 'bg-[#FFF9EF] dark:bg-[#241D12]/60'
                          : 'hover:bg-[#FAF8F4]/60 dark:hover:bg-[#172C27]/50'
                      }
                    >
                      <td className="px-3 py-2">
                        <input
                          type="text"
                          disabled={readOnly}
                          value={item.item_name}
                          onChange={(e) => handleUpdateLineItem(item.id, 'item_name', e.target.value)}
                          placeholder={t('documentsPage.itemized.placeholders.itemName')}
                          aria-label={t('documentsPage.itemized.columns.itemName')}
                          className="w-full rounded-lg border border-[#DDD8CE] bg-white px-2.5 py-1.5 text-xs text-[#1E2421] focus:border-[#173D35] focus:outline-none disabled:bg-[#F7F5EF] dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                        />
                      </td>
                      <td className="px-2 py-2">
                        <input
                          type="number"
                          step="any"
                          min="0.001"
                          disabled={readOnly}
                          value={item.quantity === null ? '' : String(item.quantity)}
                          onChange={(e) => handleUpdateLineItem(item.id, 'quantity', e.target.value)}
                          placeholder="—"
                          aria-label={t('documentsPage.itemized.columns.qty')}
                          className="w-full rounded-lg border border-[#DDD8CE] bg-white px-2 py-1.5 text-right tabular-nums text-xs text-[#1E2421] focus:border-[#173D35] focus:outline-none disabled:bg-[#F7F5EF] dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                        />
                      </td>
                      <td className="px-2 py-2">
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          disabled={readOnly}
                          value={item.unit_price === null ? '' : String(item.unit_price)}
                          onChange={(e) => handleUpdateLineItem(item.id, 'unit_price', e.target.value)}
                          placeholder="—"
                          aria-label={t('documentsPage.itemized.columns.unitPrice')}
                          className="w-full rounded-lg border border-[#DDD8CE] bg-white px-2 py-1.5 text-right tabular-nums text-xs text-[#1E2421] focus:border-[#173D35] focus:outline-none disabled:bg-[#F7F5EF] dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                        />
                      </td>
                      <td className="px-2 py-2">
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          disabled={readOnly}
                          value={item.line_total === null ? '' : String(item.line_total)}
                          onChange={(e) => handleUpdateLineItem(item.id, 'line_total', e.target.value)}
                          placeholder="—"
                          aria-label={t('documentsPage.itemized.columns.lineTotal')}
                          className="w-full rounded-lg border border-[#DDD8CE] bg-white px-2 py-1.5 text-right tabular-nums text-xs font-medium text-[#1E2421] focus:border-[#173D35] focus:outline-none disabled:bg-[#F7F5EF] dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                        />
                      </td>
                      {!readOnly && (
                        <td className="px-2 py-2 text-center">
                          <button
                            type="button"
                            onClick={() => handleRemoveLineItem(item.id)}
                            aria-label={t('documentsPage.itemized.removeItemAria', {
                              name: item.item_name || t('documentsPage.itemized.heading'),
                            })}
                            className="rounded-lg p-1 text-[#7B8681] hover:bg-[#FDF3F0] hover:text-[#B5413B] dark:hover:bg-[#2A1714] dark:hover:text-[#F4A28C]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      )}
                    </tr>
                    {hasIssue && (
                      <tr className="bg-[#FFF9EF] dark:bg-[#241D12]/60">
                        <td
                          colSpan={readOnly ? 4 : 5}
                          className="px-3 pb-2 pt-0 text-[11px] font-medium text-[#9A5B13] dark:text-[#F2C98A]"
                        >
                          <span className="inline-flex items-center gap-1">
                            <AlertTriangle className="h-3 w-3 shrink-0" />
                            {rowIssues.join(' · ')}
                          </span>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Subtotal, Tax Breakdown & Grand Total Summary */}
      <div className="grid grid-cols-1 gap-4 rounded-xl border border-[#E5E1D8] bg-white p-4 lg:grid-cols-2 dark:border-[#223A34] dark:bg-[#132420]">
        {/* Left: Tax Breakdown */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#173D35] dark:text-[#F4F2EC]">
              {t('documentsPage.itemized.taxBreakdownHeading')}
            </span>
            {!readOnly && (
              <button
                type="button"
                onClick={handleAddTaxRow}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#173D35] hover:underline dark:text-[#D9B66F]"
              >
                <Plus className="h-3 w-3" />
                {t('documentsPage.itemized.addTaxRow')}
              </button>
            )}
          </div>

          {taxBreakdown.length === 0 ? (
            <p className="text-xs text-[#6B7671] dark:text-[#9AA9A2]">
              {t('documentsPage.itemized.noTaxLinesHint')}
            </p>
          ) : (
            <div className="space-y-2">
              {taxBreakdown.map((taxRow, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <input
                    type="text"
                    disabled={readOnly}
                    value={taxRow.label}
                    onChange={(e) => handleUpdateTaxRow(idx, 'label', e.target.value)}
                    placeholder={t('documentsPage.itemized.placeholders.taxLabel')}
                    aria-label={t('documentsPage.itemized.taxLabelHeader')}
                    className="min-w-0 flex-1 rounded-lg border border-[#DDD8CE] bg-[#FAF8F4] px-2.5 py-1.5 text-xs text-[#1E2421] focus:border-[#173D35] focus:bg-white focus:outline-none dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                  />
                  <div className="relative w-16">
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      disabled={readOnly}
                      value={taxRow.rate_percent === null ? '' : String(taxRow.rate_percent)}
                      onChange={(e) => handleUpdateTaxRow(idx, 'rate_percent', e.target.value)}
                      placeholder="%"
                      aria-label={t('documentsPage.itemized.taxRateHeader')}
                      className="w-full rounded-lg border border-[#DDD8CE] bg-[#FAF8F4] px-2 py-1.5 text-right tabular-nums text-xs text-[#1E2421] focus:border-[#173D35] focus:bg-white focus:outline-none dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                    />
                  </div>
                  <div className="w-24">
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      disabled={readOnly}
                      value={taxRow.amount === null ? '' : String(taxRow.amount)}
                      onChange={(e) => handleUpdateTaxRow(idx, 'amount', e.target.value)}
                      placeholder={t('documentsPage.itemized.placeholders.taxAmount')}
                      aria-label={t('documentsPage.itemized.taxAmountHeader')}
                      className="w-full rounded-lg border border-[#DDD8CE] bg-[#FAF8F4] px-2 py-1.5 text-right tabular-nums text-xs text-[#1E2421] focus:border-[#173D35] focus:bg-white focus:outline-none dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                    />
                  </div>
                  {!readOnly && (
                    <button
                      type="button"
                      onClick={() => handleRemoveTaxRow(idx)}
                      aria-label={t('documentsPage.itemized.removeTaxRowAria')}
                      className="rounded-lg p-1 text-[#7B8681] hover:bg-[#FDF3F0] hover:text-[#B5413B] dark:hover:bg-[#2A1714] dark:hover:text-[#F4A28C]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          <div className="pt-1">
            <label className="block text-[11px] font-medium text-[#56615C] dark:text-[#A5B9A5]">
              {t('documentsPage.itemized.currencyIsoLabel')}
            </label>
            <input
              type="text"
              maxLength={3}
              disabled={readOnly}
              value={currency}
              onChange={(e) => onCurrencyChange(e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))}
              placeholder="CAD"
              className="mt-1 w-24 rounded-lg border border-[#DDD8CE] bg-[#FAF8F4] px-2.5 py-1.5 tabular-nums text-xs uppercase text-[#1E2421] focus:border-[#173D35] focus:bg-white focus:outline-none dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
            />
          </div>
        </div>

        {/* Right: Subtotal, Tax & Grand Total Reconciliation */}
        <div className="space-y-2.5 border-t border-[#EFECE3] pt-3 lg:border-l lg:border-t-0 lg:pl-4 lg:pt-0 dark:border-[#1E352F]">
          <div className="flex items-center justify-between text-xs text-[#56615C] dark:text-[#A5B9A5]">
            <span>
              {t('documentsPage.itemized.sumOfItems', {
                done: validation.itemsWithTotalCount,
                total: lineItems.length,
              })}
            </span>
            <span className="tabular-nums font-medium text-[#1E2421] dark:text-[#F4F2EC]">
              {validation.itemsSum !== null ? formatAmount(validation.itemsSum) : '—'}
            </span>
          </div>

          <div className="flex items-center justify-between gap-3">
            <label className="text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
              {t('documentsPage.itemized.subtotalWithCurrency', { currency: currencyLabel })}
            </label>
            <input
              type="number"
              step="0.01"
              min="0"
              disabled={readOnly}
              value={subtotal}
              onChange={(e) => onSubtotalChange(e.target.value)}
              placeholder="—"
              aria-label={t('documentsPage.itemized.subtotalLabel')}
              className="w-32 rounded-lg border border-[#DDD8CE] bg-[#FAF8F4] px-2.5 py-1.5 text-right tabular-nums text-xs text-[#1E2421] focus:border-[#173D35] focus:bg-white focus:outline-none dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
            />
          </div>

          <div className="flex items-center justify-between gap-3">
            <label className="text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
              {t('documentsPage.itemized.gstHstWithCurrency', { currency: currencyLabel })}
            </label>
            <input
              type="number"
              step="0.01"
              min="0"
              disabled={readOnly}
              value={taxAmount}
              onChange={(e) => onTaxAmountChange(e.target.value)}
              placeholder="—"
              aria-label={t('documentsPage.itemized.gstHstLabel')}
              className="w-32 rounded-lg border border-[#DDD8CE] bg-[#FAF8F4] px-2.5 py-1.5 text-right tabular-nums text-xs text-[#1E2421] focus:border-[#173D35] focus:bg-white focus:outline-none dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
            />
          </div>

          <div className="flex items-center justify-between gap-3 border-t border-[#EFECE3] pt-2.5 dark:border-[#1E352F]">
            <div>
              <label className="block text-xs font-semibold text-[#173D35] dark:text-[#F4F2EC]">
                {t('documentsPage.itemized.totalWithCurrency', { currency: currencyLabel })}
              </label>
              <span className="text-[11px] text-[#6B7671] dark:text-[#9AA9A2]">
                {documentType === 'invoice' && paymentStatus !== 'paid'
                  ? t('documentsPage.itemized.grandTotalInvoiceObligation')
                  : t('documentsPage.itemized.grandTotalSingleTx')}
              </span>
            </div>
            <input
              type="number"
              step="0.01"
              min="0.01"
              disabled={readOnly}
              value={grandTotal}
              onChange={(e) => onGrandTotalChange(e.target.value)}
              placeholder={t('documentsPage.itemized.placeholders.lineTotal')}
              aria-label={t('documentsPage.itemized.totalLabel')}
              className="w-32 rounded-lg border-2 border-[#173D35]/40 bg-white px-2.5 py-1.5 text-right tabular-nums text-sm font-bold text-[#173D35] focus:border-[#173D35] focus:outline-none dark:border-[#D9B66F]/50 dark:bg-[#0E1C18] dark:text-[#F4F2EC]"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
