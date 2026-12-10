export const documentsEn = {
  documentsPage: {
    title: 'Documents & AI',
    pennyNote: {
      title: "I've found some details. Please review them.",
      message_one:
        'There is 1 document ready to confirm. Expand a card to review items and click Confirm & Save.',
      message_other:
        'There are {{count}} documents ready to confirm. Expand a card to review items and click Confirm & Save.',
    },
    upload: {
      selectDocument: 'Select Document (PDF, JPG, PNG · Max 10 MB)',
      chooseFile: 'Choose file',
      noFileChosen: 'No file chosen',
      selectFileAria: 'Select document file',
      documentType: 'Document Type',
      notesOptional: 'Notes (optional)',
      notesPlaceholder: 'e.g. home office bill, T4 slip consultation',
      uploadDocument: 'Upload Document',
      uploading: 'Uploading...',
      autoDetectedType: 'Auto-detected as {{type}} based on filename.',
      autoDetectedInvoice:
        'Auto-selected Invoice from filename. Unpaid invoices are tracked as financial obligations until payment is explicitly recorded.',
      autoDetectedStatement:
        'Auto-selected Bank Statement from filename. Individual deposits and withdrawals will be extracted for review separately from opening and closing balances.',
      dismissErrorAria: 'Dismiss error',
      selectedFileInfo: 'Selected: {{name}} ({{size}})',
      errors: {
        unsupportedType: 'Unsupported file type. Upload a PDF, JPG, or PNG file.',
        fileTooLarge: 'File exceeds the 10 MB upload limit.',
        selectFirst: 'Please select a PDF, JPG, or PNG file first.',
        uploadFailed: 'Document upload failed.',
      },
    },
    docTypes: {
      receipt: 'Receipt',
      invoice: 'Invoice',
      statement: 'Bank Statement',
      t4: 'Tax Slip',
      other: 'Other',
    },
    tabs: {
      all: 'All ({{count}})',
      review: 'Ready to Confirm ({{count}})',
      confirmed: 'Confirmed ({{count}})',
      uploaded: 'Uploaded ({{count}})',
      collapseAll: 'Collapse all',
      collapseAllCount: 'Collapse all ({{count}})',
    },
    status: {
      Uploaded: 'Uploaded',
      Processing: 'Processing...',
      'Review Required': 'Ready to Confirm',
      'Client Confirmed': 'Confirmed',
      Confirmed: 'Confirmed',
      Failed: 'Failed',
      recorded: 'Recorded',
      verified: 'Verified',
    },
    paymentStatus: {
      unpaid: 'Unpaid',
      partially_paid: 'Partially Paid',
      paid: 'Paid',
      unknown: 'Payment Status Unknown',
      paidInFull: 'Paid in Full',
      unknownNeedsConfirmation: 'Unknown (Needs confirmation)',
    },
    emptyState: {
      none: 'No documents uploaded yet.',
      noneInFilter: 'No documents match this filter.',
      uploadFirstHint: 'Upload a receipt, invoice, bank statement, or tax slip above to get started.',
      vaultEmptyTitle: 'Your document vault is empty',
      vaultEmptyDesc:
        'Upload a receipt, invoice, bank statement, or tax slip above to extract details for your review.',
      switchTabsDesc: 'Switch tabs above to inspect other uploaded or confirmed documents.',
    },
    card: {
      issuedOn: 'Issued {{date}}',
      dueOn: 'Due {{date}}',
      uploadedOn: 'Uploaded {{date}}',
      invoiceNumber: 'Invoice #{{number}}',
      customer: 'Customer: {{name}}',
      total: 'Total',
      amountDue: 'Amount Due',
      closingBalance: 'Closing Balance',
      amountPaid: 'Paid {{amount}}',
      itemsCount_one: '{{count}} item',
      itemsCount_other: '{{count}} items',
      txCount_one: '{{count}} transaction',
      txCount_other: '{{count}} transactions',
      txCountImported_one: '{{count}} imported transaction',
      txCountImported_other: '{{count}} imported transactions',
      linkedTxLabel: 'Linked to ledger',
      viewDetails: 'View Details',
      hideDetails: 'Hide Details',
      extract: 'Extract',
      extracting: 'Processing...',
      reviewConfirm: 'Review & Confirm',
      recordPayment: 'Record Payment',
      moreActions: 'More actions for {{file}}',
      legacyInvoiceBadge: 'Unpaid invoice — check linked expense',
      meta: {
        fileName: 'File name:',
        fileSize: 'File size:',
        items: 'Items:',
        linkedTransactions: 'Linked transactions:',
        linkedCount_one: '{{count}} linked transaction',
        linkedCount_other: '{{count}} linked transactions',
        privatePath: 'Private path:',
        note: 'Note:',
        samplePreviewHeading: 'Sample Document Contents (Demo Preview)',
      },
      menu: {
        viewOriginal: 'View Original',
        download: 'Download',
        viewLinkedTx: 'View Linked Transaction',
        viewLinkedTxs: 'View Linked Transactions ({{count}})',
        noLinkedTx: 'No Linked Transaction',
        editDetails: 'Edit Details',
        recordInvoicePayment: 'Record Invoice Payment',
        reconcileAsUnpaid: 'Reconcile as Unpaid Invoice',
        reRunExtraction: 'Re-run AI Extraction',
        runExtraction: 'Run AI Extraction',
        deleteDocument: 'Delete Document',
        verifiedByCpaLocked: 'CPA-Verified (Cannot Delete)',
        processing: 'Processing...',
        verifiedLockTooltip:
          'Professionally verified documents and records linked to verified transactions cannot be deleted.',
        processingLockTooltip: 'Wait until AI extraction finishes before deleting this document.',
      },
    },
    review: {
      cpaVerifiedBannerTitle: 'Confirmed & Professionally Verified (Read-Only)',
      cpaVerifiedBannerDesc:
        'This document and its linked ledger entry have been verified by your CPA advisor and cannot be edited or deleted.',
      confirmedInvoicePaidTitle: 'Confirmed Invoice — Payment Recorded',
      confirmedInvoiceUnpaidTitle: 'Confirmed Invoice — Financial Obligation Saved',
      confirmedCompleteTitle: 'Confirmed — Financial Record Complete',
      confirmedCpaReadOnlyDesc:
        'This document and its linked ledger record are locked in read-only mode after CPA verification.',
      confirmedUnpaidDesc:
        'This confirmed invoice is saved as an unpaid/open obligation without creating a paid expense transaction. Click Record Payment once payment is actually made.',
      confirmedReceiptDesc:
        'Your confirmed details, items, and single recorded grand-total transaction are saved in read-only mode. Optional CPA tax verification remains separate.',
      savedReviewNote: 'Saved Review Note:',
      reviewGuidanceInvoice:
        'AI extraction produces editable suggestions only. Verify the invoice number, dates, items, GST/HST, and payment status before clicking Confirm & Save. Unpaid, partially paid, or unknown-status invoices are saved as obligations without automatically recording a paid expense.',
      reviewGuidanceDefault:
        'AI extraction produces editable suggestions only. Review every field and item before clicking Confirm & Save. Confirming saves at most one recorded ledger transaction for the grand total (optional CPA tax verification remains separate).',
      confirmationFailedHeading: 'Confirmation could not be completed',
      clientConfirmedBannerTitle: 'Document Confirmed',
      clientConfirmedBannerDesc:
        'Saved in your records. Use the actions menu if you need to edit details or record an invoice payment.',
      unpaidInvoiceNotice:
        'Unpaid invoice obligation — no paid expense transaction has been added to your ledger yet.',
      partialInvoiceNotice:
        'Partially paid invoice — {{paid}} paid, {{due}} remaining balance.',
      unknownInvoiceNotice:
        'Invoice payment status is unconfirmed — no paid expense transaction has been recorded.',
      legacyInvoiceWarningTitle: 'Possible unpaid invoice recorded as an expense',
      legacyInvoiceWarningDesc:
        'This invoice has a linked recorded expense transaction even though it does not show as paid. Use Reconcile as Unpaid Invoice if you have not paid it yet.',
      aiSummaryNote: 'AI Review Note:',
      notExtractedTitle: 'This document is ready for AI extraction.',
      notExtractedDesc:
        'Run AI extraction to pull merchant, date, items, GST/HST, and totals for your review.',
      failedTitle: 'Previous AI extraction failed.',
      failedDesc:
        'Verify the file is legible and try running AI extraction again.',
      processingTitle: 'Processing...',
      processingDesc:
        'Reading merchant, dates, totals, GST/HST, and items. This takes a few seconds.',
      reviewHeading: 'Review Extracted Details',
      reviewSubheading:
        'Verify and adjust every field against your original document before confirming.',
      invoiceSafeguardNote:
        'Invoices are never assumed to be paid. Only invoices explicitly marked Paid in Full create a ledger expense on the payment date you specify.',
      linkedTxVerifiedNotice:
        'Already linked to 1 CPA-verified ledger transaction ({{amount}}). Confirming preserves this transaction without creating a duplicate.',
      linkedTxUnpaidNotice:
        'Linked to an existing recorded transaction ({{amount}}). Because this invoice is not marked Paid, confirming will not create any duplicate transaction.',
      linkedTxUpdateNotice:
        'Already linked to 1 recorded ledger transaction ({{amount}}). Confirming will update this existing transaction with your edited total rather than creating a duplicate.',
      inspect: 'Inspect',
      obligationOnlyTitle:
        'Financial obligation only — no paid expense transaction will be created',
      obligationOnlyDesc:
        'Because this invoice is marked {{status}}, clicking Confirm & Save saves the confirmed invoice without recording a paid expense. Use Record Payment later once payment is actually made.',
      paidInvoiceTxCheckbox:
        'Record 1 single paid ledger transaction for {{amount}} linked to this paid invoice. Required to confirm an invoice as Paid in Full. To confirm now and record payment later, change Payment Status above to Unpaid or Unknown.',
      paidInvoiceCheckboxUncheckedWarn:
        'Recording the ledger transaction and entering an Actual Payment Date are required to confirm an invoice as Paid in Full. Check the box above or switch Payment Status to Unpaid or Unknown.',
      receiptTxCheckbox:
        'Record 1 single ledger transaction for the final total ({{amount}}) linked to this document. Individual items remain on this extraction record and are not counted as separate expenses.',
      fields: {
        documentType: 'Document Type',
        transactionType: 'Transaction Type',
        merchant: 'Merchant',
        merchantIssuer: 'Merchant / Issuer',
        employer: 'Employer',
        date: 'Date',
        issueDate: 'Issue Date',
        dueDate: 'Due Date',
        invoiceNumber: 'Invoice #',
        customerName: 'Customer / Billed To',
        subtotal: 'Subtotal',
        gstHst: 'GST/HST',
        total: 'Total',
        totalWithCurrency: 'Total ({{currency}})',
        grandTotalCad: 'Total (CAD)',
        amountPaid: 'Amount Paid',
        amountPaidSoFar: 'Amount Paid So Far ({{currency}})',
        balanceDue: 'Amount Due',
        paymentStatus: 'Payment Status',
        actualPaymentDate: 'Actual Payment Date',
        paymentDateHint:
          'Required. Select the actual date payment was made — the invoice issue date is never used automatically.',
        unpaidOption: 'Unpaid (Balance Due)',
        unknownVerifyLater: 'Unknown (Verify Later)',
        category: 'Category',
        items: 'Items',
        box14Income: 'T4 Box 14 — Employment Income (CAD)',
        box22Tax: 'T4 Box 22 — Income Tax Deducted (CAD)',
        currency: 'Currency',
        status: 'Status',
        notes: 'Notes',
        linkedTransaction: 'Linked Transaction',
        expense: 'Expense',
        income: 'Income',
        expensesGroup: 'Expenses',
        deductionsGroup: 'Deductions & Credits',
        notProvided: 'Not provided',
        merchantPlaceholder: 'Merchant or vendor name',
        invoiceNumberPlaceholder: 'e.g. INV-2026-104',
        customerPlaceholder: 'Customer or business billed',
      },
      createLedgerTxLabel: 'Also record 1 transaction in my ledger for the grand total',
      createPaidInvoiceTxLabel:
        'Record 1 paid transaction in my ledger on the actual payment date above',
      unpaidInvoiceNoTxHint:
        'Unpaid, partially paid, or unknown-status invoices are saved as obligations without creating a paid expense transaction.',
      existingLinkedTxHint:
        'This document already has a linked ledger transaction. Confirming will update it in place without creating a duplicate.',
      buttons: {
        runExtraction: 'Extract Details with AI',
        extracting: 'Processing...',
        reRunExtraction: 'Re-run AI Extraction',
        confirmSave: 'Confirm & Save',
        confirming: 'Confirming...',
        confirmInvoice: 'Confirm Invoice',
        saving: 'Saving...',
        editDetails: 'Edit Details',
        recordPayment: 'Record Payment',
        reconcileUnpaid: 'Reconcile as Unpaid Invoice',
        viewOriginal: 'View Original',
        viewLinkedTx: 'View Linked Transaction',
        deleteDocument: 'Delete Document',
        cancel: 'Cancel',
        close: 'Close',
      },
      validation: {
        merchantRequired: 'Please enter the merchant, vendor, or employer name.',
        dateRequired: 'Please enter a valid date (YYYY-MM-DD).',
        amountPositive: 'Please enter a valid positive total before confirming.',
        categoryRequired: 'Please select a category before confirming.',
        subtotalInvalid: 'Subtotal must be a valid non-negative amount.',
        taxInvalid: 'GST/HST amount must be a valid non-negative amount.',
        incomeInvalid: 'Employment income must be a valid non-negative amount.',
        taxDeductedInvalid: 'Tax deducted must be a valid non-negative amount.',
        lineItemsInvalid: 'Item quantities, unit prices, and totals must be non-negative numbers.',
        dueDateInvalid: 'Invoice due date must be a valid date (YYYY-MM-DD).',
        amountPaidInvalid: 'Amount paid must be a valid non-negative number.',
        amountPaidExceedsTotal: 'Amount paid cannot exceed the invoice total.',
        paymentDateRequired:
          'Please select the Actual Payment Date before confirming a Paid in Full invoice. The invoice issue date is never used automatically.',
        paidRequiresLedgerTx:
          'Recording a paid ledger transaction is required when confirming an invoice as Paid in Full. Check the box below or change Payment Status to Unpaid or Unknown.',
        confirmFailed: 'Unable to confirm extracted fields.',
      },
    },
    itemized: {
      heading: 'Items',
      headingWithCount_one: 'Items ({{count}})',
      headingWithCount_other: 'Items ({{count}})',
      reconciledBadge: 'Items & totals reconcile',
      reconciledDesc:
        'Line items, subtotal, tax breakdown, and grand total reconcile cleanly.',
      discrepancyBadge: 'Check math',
      discrepancyTitle:
        'Calculation discrepancy detected — please verify before confirming',
      incompleteBadge: 'Missing details',
      missingTitle:
        'Missing or uncertain itemized fields — values were not guessed',
      addItem: 'Add Item',
      emptyItems: 'No individual line items extracted.',
      addManually: 'Add a line item manually',
      emptyItemsHint: 'Add line items manually if you want an itemized breakdown.',
      columns: {
        itemName: 'Item Description',
        qty: 'Qty',
        unitPrice: 'Unit Price',
        lineTotal: 'Line Total',
        actions: 'Actions',
      },
      placeholders: {
        itemName: 'Item name as printed',
        qty: '1',
        unitPrice: '0.00',
        lineTotal: '0.00',
        taxLabel: 'GST/HST',
        taxRate: '13',
        taxAmount: '0.00',
      },
      removeItemAria: 'Remove {{name}}',
      itemsSum: 'Items sum',
      sumOfItems: 'Sum of Items ({{done}}/{{total}})',
      subtotalLabel: 'Subtotal',
      subtotalWithCurrency: 'Subtotal ({{currency}})',
      gstHstLabel: 'GST/HST',
      gstHstWithCurrency: 'GST/HST ({{currency}})',
      totalLabel: 'Total',
      totalWithCurrency: 'Total ({{currency}})',
      grandTotalInvoiceObligation:
        'Saved as invoice obligation (payment recorded separately)',
      grandTotalSingleTx: 'Saved as 1 single ledger transaction',
      taxBreakdownHeading: 'Tax Breakdown (GST/HST / PST / QST)',
      noTaxLinesHint:
        'No itemized tax lines extracted (e.g., GST, HST, PST, QST). Enter total GST/HST on the right or add a tax line.',
      addTaxRow: 'Add Tax Line',
      removeTaxRowAria: 'Remove tax line',
      taxLabelHeader: 'Tax Label',
      taxRateHeader: 'Rate (%)',
      taxAmountHeader: 'Amount',
      currencyLabel: 'Document Currency',
      currencyIsoLabel: 'Currency (3-letter ISO)',
      computedTotalHint: 'Subtotal + GST/HST = {{amount}}',
      validation: {
        missingItemName: 'Missing item name',
        missingLineTotal: 'Missing line total',
        missingQuantity: 'Missing quantity',
        missingUnitPrice: 'Missing unit price',
        qtyPriceMismatch: 'Qty × Unit Price ({{expected}}) ≠ Line Total ({{actual}})',
        flaggedUncertain: 'Flagged as uncertain by AI — verify against document',
        noItemsExtracted:
          'No individual line items were extracted. Verify whether the document is itemized or add missing items manually.',
        missingItemNameSummary:
          '{{count}} line item(s) are missing an item name — enter the exact printed description.',
        missingLineAmountSummary:
          '{{count}} line item(s) are missing a line total. Missing amounts are left blank rather than guessed.',
        lineMathMismatchSummary:
          '{{count}} line item(s) have a quantity × unit price mismatch against the line total.',
        itemsSumDiffersSubtotal:
          'Items sum ({{itemsSum}}) differs from subtotal ({{subtotal}}) by {{diff}} — check for missing items, discounts, or fees.',
        taxBreakdownDiffersTax:
          'Tax breakdown sum ({{breakdownSum}}) differs from GST/HST total ({{taxAmount}}).',
        missingTaxRowAmount: '{{count}} tax breakdown row(s) are missing an amount.',
        subtotalPlusTaxDiffersTotal:
          '{{baseLabel}} ({{baseAmount}}) + GST/HST ({{taxAmount}}) = {{expected}}, which differs from Total ({{grandTotal}}) by {{diff}}.',
        totalDiffersSubtotalMissingTax:
          'Total ({{grandTotal}}) differs from Subtotal ({{subtotal}}) by {{diff}}, but GST/HST is missing.',
        nonCadCurrency:
          'Document currency is {{currency}}. Confirm the CAD equivalent total before saving to your Canadian ledger.',
      },
    },
    bankStatement: {
      summaryHeading: 'Bank Statement Summary Balances',
      periodPrefix: 'Statement period: {{start}} to {{end}} · ',
      summaryDisclaimer:
        'Summary balances are displayed for reconciliation only and are never imported as transactions.',
      balancesReconcile: 'Balances reconcile',
      checkMath: 'Check statement math ({{diff}} difference)',
      openingBalance: 'Opening Balance',
      totalDeposits: 'Total Deposits',
      totalWithdrawals: 'Total Withdrawals',
      closingBalance: 'Closing Balance',
      reviewNotePrefix: 'Statement Review Note:',
      legacyTitle: 'Re-extract required to load individual bank statement transactions',
      legacyDesc:
        'This statement was extracted with an older single-amount parser. Closing balances are never imported as a single transaction. Re-run AI extraction to pull each deposit and withdrawal individually.',
      reRunStatementExtraction: 'Re-run Bank Statement Extraction',
      extracting: 'Processing...',
      confirmedVerifiedTitle: 'Bank Statement Confirmed & Professionally Verified',
      confirmedImportedTitle: 'Bank Statement Confirmed — Transactions Imported',
      confirmedLinkedCount_one:
        '{{count}} individual transaction linked in your ledger. Opening and closing balances were excluded.',
      confirmedLinkedCount_other:
        '{{count}} individual transactions linked in your ledger. Opening and closing balances were excluded.',
      confirmedReadOnlyDesc: 'This bank statement is confirmed in read-only mode.',
      openLedger: 'Open Ledger',
      inspect: 'Inspect',
      reviewGuidance:
        'Review each extracted statement transaction below. Edit dates, descriptions, amounts, types, or categories, and uncheck any personal or duplicate rows. Potential duplicates matching existing ledger entries are unchecked by default.',
      importErrorHeading: 'Import could not be completed',
      filters: {
        all: 'All ({{count}})',
        selected: 'Selected ({{count}})',
        duplicates: 'Duplicates ({{count}})',
        needsReview: 'Needs Review ({{count}})',
      },
      searchPlaceholder: 'Filter rows...',
      searchAria: 'Filter statement transactions',
      selectCleanRows: 'Select Clean Rows',
      excludeDuplicates: 'Exclude Duplicates',
      clear: 'Clear',
      noRowsTitle: 'No individual statement transactions were extracted',
      noRowsDesc:
        'Verify the uploaded document is a legible bank or card statement and re-run extraction.',
      columns: {
        import: 'Import',
        date: 'Date',
        description: 'Description',
        deposit: 'Deposit',
        withdrawal: 'Withdrawal',
        amountType: 'Amount & Type',
        category: 'Category',
        reviewStatus: 'Review Status',
        ledger: 'Ledger',
      },
      aria: {
        selectTx: 'Select transaction {{label}}',
        date: 'Transaction date',
        description: 'Transaction description',
        amount: 'Transaction amount',
        direction: 'Transaction direction',
        category: 'Transaction category',
      },
      rowStatus: {
        imported: 'Imported',
        repeatedLine: 'Repeated line',
        possibleDuplicate: 'Possible duplicate',
        readyToImport: 'Ready to import',
        excluded: 'Excluded',
      },
      rowIssues: {
        dateRequired: 'Date required',
        descriptionRequired: 'Description required',
        balanceSummaryRow: 'Balance summary row cannot be imported',
        amountPositive: 'Amount > $0 required',
        selectCategory: 'Select category',
      },
      backendDisabledTitle: 'Import disabled until bank statement backend support is active',
      backendDisabledDemo:
        'You can review, edit categories, and verify duplicates here, but importing multiple bank statement transactions requires a live workspace with the bank statement import migration applied.',
      backendDisabledLive:
        'Your Supabase database does not yet have the bank_statement_imports table and atomic import RPC. Apply supabase/migrations/20261122_bank_statement_import.sql to enable duplicate-safe imports.',
      confirmBarTitle_one: 'Confirm importing {{count}} bank statement transaction',
      confirmBarTitle_other: 'Confirm importing {{count}} bank statement transactions',
      confirmBarDeposits: 'Deposits:',
      confirmBarWithdrawals: 'Withdrawals:',
      confirmBarDupWarning:
        'Warning: {{count}} selected row(s) are flagged as possible duplicates.',
      confirmBarBalanceNote: 'Opening and closing balances will not be imported.',
      cancel: 'Cancel',
      importing: 'Importing...',
      confirmImport: 'Confirm Import ({{count}})',
      reRunAiExtraction: 'Re-run AI Extraction',
      selectedCounter: 'Selected: {{selected}} of {{total}}',
      importUnavailable: 'Import Unavailable (Setup Needed)',
      importUnavailableTooltip:
        'Apply supabase/migrations/20261122_bank_statement_import.sql to enable bank statement imports.',
      importSelected: 'Import Selected ({{count}})',
      errors: {
        demoBackendRequired:
          'Bank statement transaction import requires a connected live workspace with the bank statement import migration applied.',
        liveBackendRequired:
          'Safe bulk bank statement import requires applying supabase/migrations/20261122_bank_statement_import.sql first.',
        selectAtLeastOne: 'Select at least one valid bank statement transaction to import.',
        selectedInvalid:
          '{{count}} selected row(s) have missing or invalid fields. Fix or uncheck them before importing.',
        noValidSelected: 'No valid transactions are selected for import.',
        importFailed: 'Unable to import selected bank statement transactions.',
      },
      importedSuccess_one: 'Imported {{count}} bank statement transaction into your ledger.',
      importedSuccess_other: 'Imported {{count}} bank statement transactions into your ledger.',
    },
    modals: {
      closeAria: 'Close',
      preview: {
        meta: '{{type}} · {{size}} · Private Storage',
        loading: 'Generating secure signed preview...',
        downloadFile: 'Download',
        openInNewTab: 'Open Original',
        demoUnavailableTitle: 'Preview is not available for this sample file.',
        demoUnavailableDesc:
          'Sample documents in demo mode do not include an uploaded binary file. Upload your own PDF, JPG, or PNG above to preview it here.',
        signedLinkError: 'Could not generate a private preview link for this document.',
        demoSampleUnavailable: 'Original file data is not available for this demo sample.',
        loadError: 'Unable to preview document.',
        downloadError: 'Unable to download document.',
      },
      linkedTx: {
        title: 'Linked Ledger Transaction',
        subtitle: 'Single grand-total entry tied to this source document.',
        titleMultiple: 'Linked Ledger Transactions ({{count}})',
        merchant: 'Merchant',
        date: 'Date',
        category: 'Category',
        type: 'Type',
        status: 'Status',
        amount: 'Amount',
        description: 'Description',
        openTransactions: 'Open Transactions Ledger',
        close: 'Close',
      },
      recordPayment: {
        title: 'Record Invoice Payment',
        subtitle:
          'Recording a payment updates this invoice and adds 1 recorded expense transaction on the payment date.',
        invoiceTotal: 'Invoice Total',
        currentStatus: 'Current Status',
        invoiceSummary: 'Invoice Total: {{total}} · Previously Paid: {{paid}} · Remaining Due: {{due}}',
        paymentDateLabel: 'Payment Date',
        paymentAmountLabel: 'Amount Paid (CAD)',
        paymentAmountHint: 'Leave as full remaining balance for a complete payment, or enter a partial amount.',
        notesLabel: 'Payment Reference / Method (Optional)',
        notesPlaceholder: 'e.g., Interac e-Transfer, EFT #4021, Cheque',
        existingTxHint:
          'Updates the existing single recorded payment transaction for this invoice in place (duplicate transactions are prevented).',
        newTxHint:
          'Creates strictly 1 recorded ledger transaction linked to this invoice (duplicate payments are blocked).',
        submit: 'Save Payment Transaction',
        submitting: 'Recording...',
        cancel: 'Cancel',
        errors: {
          dateRequired: 'Enter a valid payment date (YYYY-MM-DD).',
          amountPositive: 'Enter a valid positive payment amount.',
          amountExceedsTotal: 'Payment amount cannot exceed the invoice total.',
          failed: 'Unable to record invoice payment.',
        },
      },
      reconcile: {
        title: 'Reconcile Confirmed Document as Invoice',
        subtitle:
          'Use this if an unpaid invoice was previously confirmed as a paid expense by mistake.',
        banner:
          'This opt-in reconciliation reclassifies your already confirmed document as an Invoice while preserving your original file, items, GST/HST breakdown, and audit trail. CPA-verified transactions are never altered or deleted.',
        linkedTxLabel: 'Existing Linked Transaction ({{amount}} · Recorded)',
        actionLegend: 'What should happen to the linked recorded transaction?',
        keepUnlinkedTx: 'Keep transaction in ledger & unlink',
        keepUnlinkedTxDesc:
          'preserves the {{amount}} entry as an unlinked ledger transaction.',
        removeRecordedTx: 'Remove premature unverified expense ({{amount}})',
        removeRecordedTxDesc:
          'removes this unverified recorded expense because the invoice is still unpaid. You can record payment once paid.',
        cpaLockedWarning:
          'This document is linked to a CPA-verified transaction and cannot be modified by a client.',
        submit: 'Confirm Reconciliation',
        submitting: 'Reconciling...',
        cancel: 'Cancel',
        errors: {
          issueDateInvalid: 'Issue date must be formatted YYYY-MM-DD.',
          dueDateInvalid: 'Due date must be formatted YYYY-MM-DD.',
          failed: 'Unable to reconcile invoice record.',
        },
      },
      editDetails: {
        title: 'Edit Confirmed Document Details',
        subtitle: '{{file}} · Confirmed',
        banner:
          'Corrections keep this record confirmed while preserving your original AI payload and immutable audit history. Optional CPA verification remains separate and cannot be altered here.',
        linkedTxActionLegend: 'Linked Recorded Transaction ({{merchant}} · {{amount}})',
        syncLinkedTx: 'Update linked recorded transaction to match',
        syncLinkedTxDesc:
          'keeps the single transaction synchronized with your edited merchant, date, category, and total.',
        unlinkKeepTx: 'Unlink & keep recorded transaction in ledger',
        unlinkKeepTxDesc:
          'retains the existing transaction untouched as an unlinked entry.',
        removeUnpaidTx: 'Remove premature unverified expense',
        removeUnpaidTxDesc:
          'available when saving an Unpaid invoice so it does not appear as a paid expense until payment is recorded.',
        saveChanges: 'Save Corrections',
        saving: 'Saving Corrections...',
        cancel: 'Cancel',
        errors: {
          merchantRequired: 'Enter the merchant, vendor, or employer name.',
          dateRequired: 'Enter a valid date (YYYY-MM-DD).',
          dueDateInvalid: 'Due date must be formatted YYYY-MM-DD.',
          subtotalInvalid: 'Subtotal must be a valid non-negative number.',
          taxInvalid: 'GST/HST amount must be a valid non-negative number.',
          partialPaidInvalid:
            'For a partially paid invoice, enter Amount Paid greater than $0 and less than the invoice total.',
          amountPositive: 'Enter a valid positive total amount before saving.',
          failed: 'Unable to save document corrections.',
        },
      },
      delete: {
        title: 'Delete Stored Document?',
        fileSummary: 'File: {{file}}',
        linkedCountHeading: 'Linked Ledger Transactions ({{count}})',
        noLinkedTxs:
          'No ledger transactions are linked to this document. Deleting will permanently remove the document record, its extraction data, and its private storage file.',
        cpaLockedWarning:
          'This document is professionally verified by a CPA or linked to a verified transaction and cannot be deleted.',
        chooseTxHandling_one: 'Choose how to handle the linked recorded transaction',
        chooseTxHandling_other: 'Choose how to handle the linked recorded transactions',
        retainTitle_one: 'Delete document & retain recorded transaction',
        retainTitle_other: 'Delete document & retain recorded transactions',
        retainDesc_one:
          'permanently removes the document and unlinks the transaction so it stays in your ledger.',
        retainDesc_other:
          'permanently removes the document and unlinks the transactions so they stay in your ledger.',
        removeTitle_one: 'Delete both the document and its linked recorded transaction',
        removeTitle_other: 'Delete both the document and its linked recorded transactions',
        removeDesc_one:
          'permanently removes the document and deletes the linked unverified recorded entry from your ledger.',
        removeDesc_other:
          'permanently removes the document and deletes the linked unverified recorded entries from your ledger.',
        auditNotice:
          'Server-side checks verify ownership and protect all professionally verified transactions. Immutable audit logs are preserved, and the private storage file is removed only after database validation succeeds.',
        cancel: 'Cancel',
        deleting: 'Deleting...',
        deleteDocAndTx: 'Delete Document & Transaction',
        deleteDocOnly: 'Delete Document',
        errors: {
          failed: 'Unable to delete document.',
        },
      },
    },
    toasts: {
      uploadLiveTitle: 'Document uploaded',
      uploadLiveDesc: 'Saved securely in private storage. Click Extract to pull details with AI.',
      uploadDemoTitle: 'Document uploaded',
      uploadDemoDesc: 'Staged in Demo Vault — click Extract to run AI extraction and review fields.',
      uploadFailedTitle: 'Upload failed',
      uploadFailedDesc: 'Check storage settings and try again.',
      fileReadError: 'Could not read file contents.',
      bankImportDemoError:
        'Bank statement transaction import requires a connected live workspace with the bank statement import migration applied.',
      bankImportLiveError:
        'Safe bulk bank statement import requires applying supabase/migrations/20261122_bank_statement_import.sql first.',
      bankImportEmptyError: 'Select at least one bank statement transaction to import.',
      bankImportReplayTitle: 'Bank statement already imported',
      bankImportReplayDesc:
        'This exact import batch was already recorded; no duplicate transactions were created.',
      bankImportSuccessTitle_one: 'Imported {{count}} bank statement transaction',
      bankImportSuccessTitle_other: 'Imported {{count}} bank statement transactions',
      bankImportSuccessDesc:
        'Selected transactions were saved as recorded ledger entries. Opening and closing balances were excluded.',
      bankImportFailedTitle: 'Bank statement import failed',
      bankImportFailedDesc: 'Unable to import selected bank statement transactions.',
      paymentNoExtractionError: 'No extraction record exists for this invoice.',
      paymentCpaLockedError:
        'This invoice already has a CPA-verified payment transaction and cannot be modified or duplicated.',
      paymentAlreadyPaidError:
        'This invoice is already marked Paid with a linked payment transaction.',
      paymentRangeError: 'Payment amount must be greater than {{min}} and at most {{max}}.',
      paymentRecordedTitle: 'Invoice payment recorded ({{status}})',
      paymentRecordedLiveDesc:
        'Saved 1 recorded ledger transaction linked to this invoice without creating duplicates.',
      paymentRecordedDemoDesc: 'Recorded 1 ledger payment transaction linked to this invoice.',
      paymentFailedTitle: 'Payment recording failed',
      paymentFailedDesc: 'Could not record invoice payment.',
      reconcileOnlyClientConfirmedError: 'Only confirmed documents can be reconciled here.',
      reconcileCpaLockedError:
        'The linked transaction is CPA-verified and cannot be unlinked or deleted.',
      reconcileSuccessTitle: 'Invoice record reconciled',
      reconcileRemovedTxDesc:
        'Reclassified as an unpaid invoice and removed the premature unverified expense transaction.',
      reconcileUnlinkedTxDesc:
        'Reclassified as an invoice and unlinked the existing transaction while preserving it in your ledger.',
      reconcileFailedTitle: 'Reconciliation failed',
      reconcileFailedDesc: 'Could not reconcile confirmed invoice.',
      updateOwnerError: 'Only the owning client can edit confirmed document details.',
      updateCpaError:
        'Professionally verified (CPA Confirmed) documents are locked and cannot be edited.',
      updateOnlyClientConfirmedError: 'Only client-confirmed documents can be corrected here.',
      updateAdminReviewedError:
        'This document has already been reviewed by an advisor and cannot be modified.',
      updateCpaTxError:
        'This document is linked to a professionally verified transaction and cannot be modified.',
      updateSuccessTitle: 'Document details updated',
      updateSavedDesc:
        'Your corrections were saved while preserving confirmation status and audit logs.',
      updateFailedTitle: 'Could not save corrections',
      updateFailedDesc: 'Could not update confirmed document details.',
      deletePermissionError: 'You do not have permission to delete this document.',
      deleteCpaError:
        'Professionally verified documents are locked and cannot be deleted.',
      deleteProcessingError:
        'This document is currently being processed. Wait for extraction to finish before deleting.',
      deleteAdminReviewedError:
        'This document has been reviewed by an advisor and cannot be deleted.',
      deleteCpaTxError:
        'This document is linked to a professionally verified transaction and cannot be deleted.',
      deleteStorageQueuedTitle: 'Document record deleted; file cleanup queued',
      deleteStorageQueuedDesc:
        'The document record was removed safely, but storage cleanup reported: {{error}}. It has been queued for recovery.',
      deleteSuccessTitle: 'Document deleted',
      deleteSuccessWithTxDesc_one:
        'Removed the document and {{count}} linked recorded transaction.',
      deleteSuccessWithTxDesc_other:
        'Removed the document and {{count}} linked recorded transactions.',
      deleteSuccessKeptTxDesc_one:
        'Removed the document and kept {{count}} recorded transaction unlinked in your ledger.',
      deleteSuccessKeptTxDesc_other:
        'Removed the document and kept {{count}} recorded transactions unlinked in your ledger.',
      deleteSuccessOnlyDesc: 'Document removed from your vault.',
      deleteFailedTitle: 'Could not delete document',
      deleteFailedDesc: 'Could not delete document.',
    },
  },
} as const;

export const documentsFr = {
  documentsPage: {
    title: 'Documents et IA',
    pennyNote: {
      title: "J'ai trouvé des détails. Veuillez les vérifier.",
      message_one:
        '1 document est prêt à confirmer. Ouvrez une carte pour vérifier les articles et cliquez sur Confirmer et enregistrer.',
      message_other:
        '{{count}} documents sont prêts à confirmer. Ouvrez une carte pour vérifier les articles et cliquez sur Confirmer et enregistrer.',
    },
    upload: {
      selectDocument: 'Sélectionner un document (PDF, JPG, PNG · 10 Mo max)',
      chooseFile: 'Choisir un fichier',
      noFileChosen: 'Aucun fichier choisi',
      selectFileAria: 'Sélectionner un fichier de document',
      documentType: 'Type de document',
      notesOptional: 'Notes (facultatif)',
      notesPlaceholder: 'ex. facture de bureau à domicile, consultation T4',
      uploadDocument: 'Téléverser le document',
      uploading: 'Téléversement…',
      autoDetectedType: 'Détecté automatiquement comme {{type}} selon le nom du fichier.',
      autoDetectedInvoice:
        'Type « Facture » sélectionné automatiquement selon le nom du fichier. Les factures impayées sont suivies comme obligations financières jusqu’à l’enregistrement explicite du paiement.',
      autoDetectedStatement:
        "Type « Relevé bancaire » sélectionné automatiquement selon le nom du fichier. Les dépôts et retraits seront extraits séparément des soldes d'ouverture et de clôture.",
      dismissErrorAria: "Fermer l'erreur",
      selectedFileInfo: 'Sélectionné : {{name}} ({{size}})',
      errors: {
        unsupportedType:
          'Type de fichier non pris en charge. Téléversez un fichier PDF, JPG ou PNG.',
        fileTooLarge: 'Le fichier dépasse la limite de téléversement de 10 Mo.',
        selectFirst: "Veuillez d'abord sélectionner un fichier PDF, JPG ou PNG.",
        uploadFailed: 'Échec du téléversement du document.',
      },
    },
    docTypes: {
      receipt: 'Reçu',
      invoice: 'Facture',
      statement: 'Relevé bancaire',
      t4: 'Feuillet fiscal',
      other: 'Autre',
    },
    tabs: {
      all: 'Tout ({{count}})',
      review: 'Prêts à confirmer ({{count}})',
      confirmed: 'Confirmés ({{count}})',
      uploaded: 'Téléversés ({{count}})',
      collapseAll: 'Tout réduire',
      collapseAllCount: 'Tout réduire ({{count}})',
    },
    status: {
      Uploaded: 'Téléversé',
      Processing: 'Analyse en cours…',
      'Review Required': 'Prêt à confirmer',
      'Client Confirmed': 'Confirmé',
      Confirmed: 'Confirmé',
      Failed: 'Échec',
      recorded: 'Enregistrée',
      verified: 'Vérifiée',
    },
    paymentStatus: {
      unpaid: 'Impayée',
      partially_paid: 'Partiellement payée',
      paid: 'Payée',
      unknown: 'Statut de paiement inconnu',
      paidInFull: 'Payée en entier',
      unknownNeedsConfirmation: 'Inconnu (à confirmer)',
    },
    emptyState: {
      none: 'Aucun document téléversé pour le moment.',
      noneInFilter: 'Aucun document ne correspond à ce filtre.',
      uploadFirstHint:
        'Téléversez un reçu, une facture, un relevé bancaire ou un feuillet fiscal ci-dessus pour commencer.',
      vaultEmptyTitle: 'Votre coffre de documents est vide',
      vaultEmptyDesc:
        'Téléversez un reçu, une facture, un relevé bancaire ou un feuillet fiscal ci-dessus pour extraire les détails à vérifier.',
      switchTabsDesc:
        "Changez d'onglet ci-dessus pour consulter vos autres documents téléversés ou confirmés.",
    },
    card: {
      issuedOn: 'Émise le {{date}}',
      dueOn: 'Échéance le {{date}}',
      uploadedOn: 'Téléversé le {{date}}',
      invoiceNumber: 'Facture n° {{number}}',
      customer: 'Client : {{name}}',
      total: 'Total',
      amountDue: 'Montant dû',
      closingBalance: 'Solde de clôture',
      amountPaid: 'Payé {{amount}}',
      itemsCount_one: '{{count}} article',
      itemsCount_other: '{{count}} articles',
      txCount_one: '{{count}} transaction',
      txCount_other: '{{count}} transactions',
      txCountImported_one: '{{count}} transaction importée',
      txCountImported_other: '{{count}} transactions importées',
      linkedTxLabel: 'Liée au grand livre',
      viewDetails: 'Voir les détails',
      hideDetails: 'Masquer les détails',
      extract: 'Extraire',
      extracting: 'Analyse en cours…',
      reviewConfirm: 'Vérifier et confirmer',
      recordPayment: 'Enregistrer un paiement',
      moreActions: "Plus d'actions pour {{file}}",
      legacyInvoiceBadge: 'Facture impayée — vérifier la dépense liée',
      meta: {
        fileName: 'Nom du fichier :',
        fileSize: 'Taille du fichier :',
        items: 'Articles :',
        linkedTransactions: 'Transactions liées :',
        linkedCount_one: '{{count}} transaction liée',
        linkedCount_other: '{{count}} transactions liées',
        privatePath: 'Chemin privé :',
        note: 'Note :',
        samplePreviewHeading: "Contenu du document d'exemple (aperçu démo)",
      },
      menu: {
        viewOriginal: "Voir l'original",
        download: 'Télécharger',
        viewLinkedTx: 'Voir la transaction liée',
        viewLinkedTxs: 'Voir les transactions liées ({{count}})',
        noLinkedTx: 'Aucune transaction liée',
        editDetails: 'Modifier les détails',
        recordInvoicePayment: 'Enregistrer un paiement de facture',
        reconcileAsUnpaid: 'Rapprocher comme facture impayée',
        reRunExtraction: "Relancer l'extraction IA",
        runExtraction: "Lancer l'extraction IA",
        deleteDocument: 'Supprimer le document',
        verifiedByCpaLocked: 'Vérifié par un CPA (suppression impossible)',
        processing: 'Analyse en cours…',
        verifiedLockTooltip:
          'Les documents vérifiés par un CPA et les dossiers liés à des transactions vérifiées ne peuvent pas être supprimés.',
        processingLockTooltip:
          "Attendez la fin de l'extraction IA avant de supprimer ce document.",
      },
    },
    review: {
      cpaVerifiedBannerTitle: 'Confirmé et vérifié par un CPA (lecture seule)',
      cpaVerifiedBannerDesc:
        'Ce document et son écriture liée au grand livre ont été vérifiés par votre conseiller CPA et ne peuvent plus être modifiés ni supprimés.',
      confirmedInvoicePaidTitle: 'Facture confirmée — Paiement enregistré',
      confirmedInvoiceUnpaidTitle: 'Facture confirmée — Obligation financière enregistrée',
      confirmedCompleteTitle: 'Confirmé — Dossier financier complet',
      confirmedCpaReadOnlyDesc:
        'Ce document et son écriture liée au grand livre sont verrouillés en lecture seule après vérification CPA.',
      confirmedUnpaidDesc:
        'Cette facture confirmée est enregistrée comme obligation impayée sans créer de dépense payée. Cliquez sur Enregistrer un paiement une fois le paiement effectué.',
      confirmedReceiptDesc:
        'Vos détails confirmés, articles et transaction unique enregistrée pour le total sont sauvegardés en lecture seule. La vérification CPA facultative demeure distincte.',
      savedReviewNote: "Note d'analyse enregistrée :",
      reviewGuidanceInvoice:
        "L'extraction IA produit uniquement des suggestions modifiables. Vérifiez le numéro de facture, les dates, les articles, la TPS/TVH et le statut de paiement avant de cliquer sur Confirmer et enregistrer. Les factures impayées, partiellement payées ou au statut inconnu sont enregistrées comme obligations financières sans créer automatiquement de dépense payée.",
      reviewGuidanceDefault:
        "L'extraction IA produit uniquement des suggestions modifiables. Vérifiez chaque champ et article avant de cliquer sur Confirmer et enregistrer. La confirmation enregistre au plus une transaction au grand livre pour le total (la vérification CPA facultative demeure distincte).",
      confirmationFailedHeading: "La confirmation n'a pas pu être effectuée",
      clientConfirmedBannerTitle: 'Document confirmé',
      clientConfirmedBannerDesc:
        "Enregistré dans vos dossiers. Utilisez le menu d'actions pour modifier les détails ou enregistrer un paiement de facture.",
      unpaidInvoiceNotice:
        "Facture impayée — aucune dépense payée n'a encore été ajoutée à votre grand livre.",
      partialInvoiceNotice:
        'Facture partiellement payée — {{paid}} payé, {{due}} restant à payer.',
      unknownInvoiceNotice:
        "Le statut de paiement de la facture n'est pas confirmé — aucune dépense payée n'a été enregistrée.",
      legacyInvoiceWarningTitle: 'Facture possiblement impayée enregistrée comme dépense',
      legacyInvoiceWarningDesc:
        "Cette facture comporte une dépense enregistrée liée même si elle n'apparaît pas comme payée. Utilisez « Rapprocher comme facture impayée » si vous ne l'avez pas encore payée.",
      aiSummaryNote: "Note d'analyse IA :",
      notExtractedTitle: "Ce document est prêt pour l'extraction IA.",
      notExtractedDesc:
        "Lancez l'extraction IA pour extraire le commerçant, la date, les articles, la TPS/TVH et les totaux à vérifier.",
      failedTitle: "L'extraction IA précédente a échoué.",
      failedDesc:
        "Vérifiez que le fichier est lisible et essayez de relancer l'extraction IA.",
      processingTitle: 'Analyse en cours…',
      processingDesc:
        'Extraction du commerçant, des dates, des totaux, de la TPS/TVH et des articles. Cela prend quelques secondes.',
      reviewHeading: 'Vérifier les détails extraits',
      reviewSubheading:
        'Vérifiez et corrigez chaque champ selon votre document original avant de confirmer.',
      invoiceSafeguardNote:
        "Une facture n'est jamais présumée payée. Seules les factures explicitement marquées « Payée en entier » créent une dépense au grand livre à la date de paiement indiquée.",
      linkedTxVerifiedNotice:
        'Déjà lié à 1 transaction vérifiée par un CPA ({{amount}}). La confirmation conserve cette transaction sans créer de doublon.',
      linkedTxUnpaidNotice:
        "Lié à une transaction enregistrée existante ({{amount}}). Comme cette facture n'est pas marquée Payée, la confirmation ne créera aucun doublon.",
      linkedTxUpdateNotice:
        'Déjà lié à 1 transaction enregistrée au grand livre ({{amount}}). La confirmation mettra à jour cette transaction avec le total modifié sans créer de doublon.',
      inspect: 'Voir',
      obligationOnlyTitle:
        'Obligation financière uniquement — aucune dépense payée ne sera créée',
      obligationOnlyDesc:
        'Comme cette facture est marquée « {{status}} », cliquer sur Confirmer et enregistrer enregistre la facture confirmée sans créer de dépense payée. Utilisez Enregistrer un paiement une fois le paiement effectué.',
      paidInvoiceTxCheckbox:
        'Enregistrer 1 seule transaction payée au grand livre de {{amount}} liée à cette facture payée. Requis pour confirmer une facture comme Payée en entier. Pour confirmer maintenant et enregistrer le paiement plus tard, changez le statut de paiement en Impayée ou Inconnu.',
      paidInvoiceCheckboxUncheckedWarn:
        "L'enregistrement de la transaction au grand livre et la saisie de la date réelle du paiement sont requis pour confirmer une facture comme Payée en entier. Cochez la case ci-dessus ou changez le statut en Impayée ou Inconnu.",
      receiptTxCheckbox:
        "Enregistrer 1 seule transaction au grand livre pour le total final ({{amount}}) liée à ce document. Les articles individuels restent sur ce relevé d'extraction et ne sont pas comptés comme dépenses séparées.",
      fields: {
        documentType: 'Type de document',
        transactionType: 'Type de transaction',
        merchant: 'Commerçant',
        merchantIssuer: 'Commerçant / Émetteur',
        employer: 'Employeur',
        date: 'Date',
        issueDate: "Date d'émission",
        dueDate: "Date d'échéance",
        invoiceNumber: 'N° de facture',
        customerName: 'Client / Facturé à',
        subtotal: 'Sous-total',
        gstHst: 'TPS/TVH',
        total: 'Total',
        totalWithCurrency: 'Total ({{currency}})',
        grandTotalCad: 'Total ($ CA)',
        amountPaid: 'Montant payé',
        amountPaidSoFar: 'Montant payé jusqu’ici ({{currency}})',
        balanceDue: 'Montant dû',
        paymentStatus: 'Statut de paiement',
        actualPaymentDate: 'Date réelle du paiement',
        paymentDateHint:
          "Obligatoire. Sélectionnez la date réelle du paiement — la date d'émission de la facture n'est jamais utilisée automatiquement.",
        unpaidOption: 'Impayée (montant dû)',
        unknownVerifyLater: 'Inconnu (à vérifier plus tard)',
        category: 'Catégorie',
        items: 'Articles',
        box14Income: "T4 Case 14 — Revenus d'emploi ($ CA)",
        box22Tax: 'T4 Case 22 — Impôt sur le revenu retenu ($ CA)',
        currency: 'Devise',
        status: 'Statut',
        notes: 'Notes',
        linkedTransaction: 'Transaction liée',
        expense: 'Dépense',
        income: 'Revenu',
        expensesGroup: 'Dépenses',
        deductionsGroup: 'Déductions et crédits',
        notProvided: 'Non fourni',
        merchantPlaceholder: 'Nom du commerçant ou du fournisseur',
        invoiceNumberPlaceholder: 'ex. FACT-2026-104',
        customerPlaceholder: 'Client ou entreprise facturée',
      },
      createLedgerTxLabel:
        'Enregistrer également 1 transaction dans mon grand livre pour le total',
      createPaidInvoiceTxLabel:
        'Enregistrer 1 transaction payée dans mon grand livre à la date réelle du paiement ci-dessus',
      unpaidInvoiceNoTxHint:
        'Les factures impayées, partiellement payées ou au statut inconnu sont enregistrées comme obligations sans créer de dépense payée.',
      existingLinkedTxHint:
        'Ce document est déjà lié à une transaction du grand livre. La confirmation la mettra à jour sans créer de doublon.',
      buttons: {
        runExtraction: "Extraire les détails avec l'IA",
        extracting: 'Analyse en cours…',
        reRunExtraction: "Relancer l'extraction IA",
        confirmSave: 'Confirmer et enregistrer',
        confirming: 'Confirmation…',
        confirmInvoice: 'Confirmer la facture',
        saving: 'Enregistrement…',
        editDetails: 'Modifier les détails',
        recordPayment: 'Enregistrer un paiement',
        reconcileUnpaid: 'Rapprocher comme facture impayée',
        viewOriginal: "Voir l'original",
        viewLinkedTx: 'Voir la transaction liée',
        deleteDocument: 'Supprimer le document',
        cancel: 'Annuler',
        close: 'Fermer',
      },
      validation: {
        merchantRequired: "Veuillez saisir le nom du commerçant, du fournisseur ou de l'employeur.",
        dateRequired: 'Veuillez saisir une date valide (AAAA-MM-JJ).',
        amountPositive: 'Veuillez saisir un total positif valide avant de confirmer.',
        categoryRequired: 'Veuillez sélectionner une catégorie avant de confirmer.',
        subtotalInvalid: 'Le sous-total doit être un montant valide non négatif.',
        taxInvalid: 'Le montant de TPS/TVH doit être un montant valide non négatif.',
        incomeInvalid: "Le revenu d'emploi doit être un montant valide non négatif.",
        taxDeductedInvalid: "L'impôt retenu doit être un montant valide non négatif.",
        lineItemsInvalid:
          'Les quantités, prix unitaires et totaux des articles doivent être des nombres non négatifs.',
        dueDateInvalid: "La date d'échéance doit être une date valide (AAAA-MM-JJ).",
        amountPaidInvalid: 'Le montant payé doit être un nombre valide non négatif.',
        amountPaidExceedsTotal:
          'Le montant payé ne peut pas dépasser le total de la facture.',
        paymentDateRequired:
          "Veuillez sélectionner la date réelle du paiement avant de confirmer une facture payée en entier. La date d'émission n'est jamais utilisée automatiquement.",
        paidRequiresLedgerTx:
          "L'enregistrement d'une transaction payée au grand livre est requis pour confirmer une facture comme payée en entier. Cochez la case ci-dessous ou changez le statut en Impayée ou Inconnu.",
        confirmFailed: 'Impossible de confirmer les champs extraits.',
      },
    },
    itemized: {
      heading: 'Articles',
      headingWithCount_one: 'Articles ({{count}})',
      headingWithCount_other: 'Articles ({{count}})',
      reconciledBadge: 'Articles et totaux concordants',
      reconciledDesc:
        'Les articles, le sous-total, le détail des taxes et le total concordent.',
      discrepancyBadge: 'Vérifier les calculs',
      discrepancyTitle:
        'Écart de calcul détecté — veuillez vérifier avant de confirmer',
      incompleteBadge: 'Détails manquants',
      missingTitle:
        "Champs détaillés manquants ou incertains — aucune valeur n'a été devinée",
      addItem: 'Ajouter un article',
      emptyItems: "Aucun article individuel n'a été extrait.",
      addManually: 'Ajouter un article manuellement',
      emptyItemsHint: 'Ajoutez des articles manuellement si vous souhaitez un détail ligne par ligne.',
      columns: {
        itemName: "Description de l'article",
        qty: 'Qté',
        unitPrice: 'Prix unit.',
        lineTotal: 'Total ligne',
        actions: 'Actions',
      },
      placeholders: {
        itemName: "Nom de l'article tel qu'imprimé",
        qty: '1',
        unitPrice: '0,00',
        lineTotal: '0,00',
        taxLabel: 'TPS/TVH',
        taxRate: '13',
        taxAmount: '0,00',
      },
      removeItemAria: 'Supprimer {{name}}',
      itemsSum: 'Somme des articles',
      sumOfItems: 'Somme des articles ({{done}}/{{total}})',
      subtotalLabel: 'Sous-total',
      subtotalWithCurrency: 'Sous-total ({{currency}})',
      gstHstLabel: 'TPS/TVH',
      gstHstWithCurrency: 'TPS/TVH ({{currency}})',
      totalLabel: 'Total',
      totalWithCurrency: 'Total ({{currency}})',
      grandTotalInvoiceObligation:
        'Enregistrée comme obligation de facture (paiement saisi séparément)',
      grandTotalSingleTx: 'Enregistré comme 1 seule transaction au grand livre',
      taxBreakdownHeading: 'Détail des taxes (TPS/TVH / TVP / TVQ)',
      noTaxLinesHint:
        'Aucune ligne de taxe extraite (ex. TPS, TVH, TVP, TVQ). Saisissez la TPS/TVH totale à droite ou ajoutez une ligne.',
      addTaxRow: 'Ajouter une taxe',
      removeTaxRowAria: 'Supprimer la ligne de taxe',
      taxLabelHeader: 'Taxe',
      taxRateHeader: 'Taux (%)',
      taxAmountHeader: 'Montant',
      currencyLabel: 'Devise du document',
      currencyIsoLabel: 'Devise (code ISO à 3 lettres)',
      computedTotalHint: 'Sous-total + TPS/TVH = {{amount}}',
      validation: {
        missingItemName: "Nom d'article manquant",
        missingLineTotal: 'Total de ligne manquant',
        missingQuantity: 'Quantité manquante',
        missingUnitPrice: 'Prix unitaire manquant',
        qtyPriceMismatch: 'Qté × Prix unit. ({{expected}}) ≠ Total ligne ({{actual}})',
        flaggedUncertain: "Signalé comme incertain par l'IA — vérifier sur le document",
        noItemsExtracted:
          "Aucun article individuel n'a été extrait. Vérifiez si le document est détaillé ou ajoutez les articles manquants manuellement.",
        missingItemNameSummary:
          "{{count}} article(s) n'ont pas de description — saisissez le libellé exact imprimé.",
        missingLineAmountSummary:
          "{{count}} article(s) n'ont pas de total de ligne. Les montants manquants restent vides au lieu d'être devinés.",
        lineMathMismatchSummary:
          '{{count}} article(s) présentent un écart entre quantité × prix unitaire et le total de la ligne.',
        itemsSumDiffersSubtotal:
          'La somme des articles ({{itemsSum}}) diffère du sous-total ({{subtotal}}) de {{diff}} — vérifiez les articles manquants, rabais ou frais.',
        taxBreakdownDiffersTax:
          'La somme du détail des taxes ({{breakdownSum}}) diffère du total TPS/TVH ({{taxAmount}}).',
        missingTaxRowAmount: "{{count}} ligne(s) de taxe n'ont pas de montant.",
        subtotalPlusTaxDiffersTotal:
          '{{baseLabel}} ({{baseAmount}}) + TPS/TVH ({{taxAmount}}) = {{expected}}, ce qui diffère du Total ({{grandTotal}}) de {{diff}}.',
        totalDiffersSubtotalMissingTax:
          'Le Total ({{grandTotal}}) diffère du Sous-total ({{subtotal}}) de {{diff}}, mais la TPS/TVH est manquante.',
        nonCadCurrency:
          "La devise du document est {{currency}}. Confirmez l'équivalent en $ CA avant d'enregistrer dans votre grand livre canadien.",
      },
    },
    bankStatement: {
      summaryHeading: 'Soldes sommaires du relevé bancaire',
      periodPrefix: 'Période du relevé : {{start}} au {{end}} · ',
      summaryDisclaimer:
        'Les soldes sommaires sont affichés à des fins de rapprochement uniquement et ne sont jamais importés comme transactions.',
      balancesReconcile: 'Les soldes concordent',
      checkMath: 'Vérifier les calculs du relevé (écart de {{diff}})',
      openingBalance: "Solde d'ouverture",
      totalDeposits: 'Total des dépôts',
      totalWithdrawals: 'Total des retraits',
      closingBalance: 'Solde de clôture',
      reviewNotePrefix: "Note d'analyse du relevé :",
      legacyTitle:
        'Réextraction requise pour charger les transactions individuelles du relevé bancaire',
      legacyDesc:
        "Ce relevé a été extrait avec un ancien analyseur à montant unique. Un solde de clôture n'est jamais importé comme transaction unique. Relancez l'extraction IA pour extraire chaque dépôt et retrait séparément.",
      reRunStatementExtraction: "Relancer l'extraction du relevé bancaire",
      extracting: 'Analyse en cours…',
      confirmedVerifiedTitle: 'Relevé bancaire confirmé et vérifié par un CPA',
      confirmedImportedTitle: 'Relevé bancaire confirmé — transactions importées',
      confirmedLinkedCount_one:
        "{{count}} transaction individuelle liée à votre grand livre. Les soldes d'ouverture et de clôture ont été exclus.",
      confirmedLinkedCount_other:
        "{{count}} transactions individuelles liées à votre grand livre. Les soldes d'ouverture et de clôture ont été exclus.",
      confirmedReadOnlyDesc: 'Ce relevé bancaire est confirmé en lecture seule.',
      openLedger: 'Ouvrir le grand livre',
      inspect: 'Voir',
      reviewGuidance:
        "Vérifiez chaque transaction extraite du relevé ci-dessous. Modifiez les dates, descriptions, montants, types ou catégories et décochez toute ligne personnelle ou en double. Les doublons potentiels correspondant au grand livre sont décochés par défaut.",
      importErrorHeading: "L'importation n'a pas pu être effectuée",
      filters: {
        all: 'Tout ({{count}})',
        selected: 'Sélectionnées ({{count}})',
        duplicates: 'Doublons ({{count}})',
        needsReview: 'À vérifier ({{count}})',
      },
      searchPlaceholder: 'Filtrer les lignes…',
      searchAria: 'Filtrer les transactions du relevé',
      selectCleanRows: 'Sélectionner les lignes valides',
      excludeDuplicates: 'Exclure les doublons',
      clear: 'Tout décocher',
      noRowsTitle: "Aucune transaction individuelle n'a été extraite du relevé",
      noRowsDesc:
        "Vérifiez que le document téléversé est un relevé bancaire ou de carte lisible, puis relancez l'extraction.",
      columns: {
        import: 'Importer',
        date: 'Date',
        description: 'Description',
        deposit: 'Dépôt',
        withdrawal: 'Retrait',
        amountType: 'Montant et type',
        category: 'Catégorie',
        reviewStatus: 'Statut de vérification',
        ledger: 'Grand livre',
      },
      aria: {
        selectTx: 'Sélectionner la transaction {{label}}',
        date: 'Date de la transaction',
        description: 'Description de la transaction',
        amount: 'Montant de la transaction',
        direction: 'Sens de la transaction',
        category: 'Catégorie de la transaction',
      },
      rowStatus: {
        imported: 'Importée',
        repeatedLine: 'Ligne répétée',
        possibleDuplicate: 'Doublon possible',
        readyToImport: 'Prête à importer',
        excluded: 'Exclue',
      },
      rowIssues: {
        dateRequired: 'Date requise',
        descriptionRequired: 'Description requise',
        balanceSummaryRow: 'Une ligne de solde ne peut pas être importée',
        amountPositive: 'Montant > 0 $ requis',
        selectCategory: 'Choisir une catégorie',
      },
      backendDisabledTitle:
        "Importation désactivée tant que le support serveur des relevés bancaires n'est pas actif",
      backendDisabledDemo:
        "Vous pouvez vérifier, modifier les catégories et repérer les doublons ici, mais l'importation multiple de transactions bancaires nécessite un espace connecté avec la migration d'importation appliquée.",
      backendDisabledLive:
        "Votre base Supabase ne dispose pas encore de la table bank_statement_imports ni de la fonction RPC atomique. Appliquez supabase/migrations/20261122_bank_statement_import.sql pour activer l'importation sans doublon.",
      confirmBarTitle_one:
        "Confirmer l'importation de {{count}} transaction du relevé bancaire",
      confirmBarTitle_other:
        "Confirmer l'importation de {{count}} transactions du relevé bancaire",
      confirmBarDeposits: 'Dépôts :',
      confirmBarWithdrawals: 'Retraits :',
      confirmBarDupWarning:
        'Attention : {{count}} ligne(s) sélectionnée(s) sont signalées comme doublons possibles.',
      confirmBarBalanceNote:
        "Les soldes d'ouverture et de clôture ne seront pas importés.",
      cancel: 'Annuler',
      importing: 'Importation…',
      confirmImport: "Confirmer l'importation ({{count}})",
      reRunAiExtraction: "Relancer l'extraction IA",
      selectedCounter: 'Sélectionnées : {{selected}} sur {{total}}',
      importUnavailable: 'Importation indisponible (configuration requise)',
      importUnavailableTooltip:
        "Appliquez supabase/migrations/20261122_bank_statement_import.sql pour activer l'importation de relevés bancaires.",
      importSelected: 'Importer la sélection ({{count}})',
      errors: {
        demoBackendRequired:
          "L'importation de transactions de relevé bancaire nécessite un espace connecté avec la migration d'importation appliquée.",
        liveBackendRequired:
          "L'importation sécurisée de relevé bancaire nécessite d'abord d'appliquer supabase/migrations/20261122_bank_statement_import.sql.",
        selectAtLeastOne:
          'Sélectionnez au moins une transaction valide du relevé bancaire à importer.',
        selectedInvalid:
          '{{count}} ligne(s) sélectionnée(s) comportent des champs manquants ou invalides. Corrigez-les ou décochez-les avant d’importer.',
        noValidSelected: "Aucune transaction valide n'est sélectionnée pour l'importation.",
        importFailed:
          "Impossible d'importer les transactions sélectionnées du relevé bancaire.",
      },
      importedSuccess_one:
        '{{count}} transaction du relevé bancaire importée dans votre grand livre.',
      importedSuccess_other:
        '{{count}} transactions du relevé bancaire importées dans votre grand livre.',
    },
    modals: {
      closeAria: 'Fermer',
      preview: {
        meta: '{{type}} · {{size}} · Stockage privé',
        loading: "Génération de l'aperçu sécurisé…",
        downloadFile: 'Télécharger',
        openInNewTab: "Ouvrir l'original",
        demoUnavailableTitle: "L'aperçu n'est pas disponible pour ce fichier d'exemple.",
        demoUnavailableDesc:
          "Les documents d'exemple en mode démo ne contiennent pas de fichier binaire téléversé. Téléversez votre propre fichier PDF, JPG ou PNG ci-dessus pour l'afficher ici.",
        signedLinkError: "Impossible de générer un lien d'aperçu privé pour ce document.",
        demoSampleUnavailable:
          "Les données du fichier original ne sont pas disponibles pour cet exemple démo.",
        loadError: "Impossible d'afficher l'aperçu du document.",
        downloadError: 'Impossible de télécharger le document.',
      },
      linkedTx: {
        title: 'Transaction liée au grand livre',
        subtitle: 'Écriture unique pour le total liée à ce document source.',
        titleMultiple: 'Transactions liées au grand livre ({{count}})',
        merchant: 'Commerçant',
        date: 'Date',
        category: 'Catégorie',
        type: 'Type',
        status: 'Statut',
        amount: 'Montant',
        description: 'Description',
        openTransactions: 'Ouvrir le grand livre des transactions',
        close: 'Fermer',
      },
      recordPayment: {
        title: 'Enregistrer un paiement de facture',
        subtitle:
          "L'enregistrement d'un paiement met à jour cette facture et ajoute 1 dépense enregistrée à la date du paiement.",
        invoiceTotal: 'Total de la facture',
        currentStatus: 'Statut actuel',
        invoiceSummary:
          'Total de la facture : {{total}} · Déjà payé : {{paid}} · Solde dû : {{due}}',
        paymentDateLabel: 'Date du paiement',
        paymentAmountLabel: 'Montant payé ($ CA)',
        paymentAmountHint:
          'Conservez le solde complet pour un paiement intégral ou saisissez un montant partiel.',
        notesLabel: 'Référence / mode de paiement (facultatif)',
        notesPlaceholder: 'ex. Virement Interac, TEF n° 4021, chèque',
        existingTxHint:
          'Met à jour la transaction de paiement enregistrée existante pour cette facture (les doublons sont bloqués).',
        newTxHint:
          'Crée strictement 1 transaction enregistrée liée à cette facture au grand livre (les paiements en double sont bloqués).',
        submit: 'Enregistrer la transaction de paiement',
        submitting: 'Enregistrement…',
        cancel: 'Annuler',
        errors: {
          dateRequired: 'Saisissez une date de paiement valide (AAAA-MM-JJ).',
          amountPositive: 'Saisissez un montant de paiement positif valide.',
          amountExceedsTotal:
            'Le montant du paiement ne peut pas dépasser le total de la facture.',
          failed: "Impossible d'enregistrer le paiement de la facture.",
        },
      },
      reconcile: {
        title: 'Rapprocher le document confirmé comme facture',
        subtitle:
          'Utilisez cette option si une facture impayée a été confirmée par erreur comme dépense payée.',
        banner:
          "Ce rapprochement reclasse votre document déjà confirmé comme facture tout en conservant le fichier original, les articles, le détail TPS/TVH et la piste d'audit. Les transactions vérifiées par un CPA ne sont jamais modifiées ni supprimées.",
        linkedTxLabel: 'Transaction liée existante ({{amount}} · Enregistrée)',
        actionLegend: 'Que faire de la transaction enregistrée liée ?',
        keepUnlinkedTx: 'Conserver la transaction au grand livre et dissocier',
        keepUnlinkedTxDesc:
          "conserve l'écriture de {{amount}} comme transaction non liée au grand livre.",
        removeRecordedTx: 'Supprimer la dépense non vérifiée prématurée ({{amount}})',
        removeRecordedTxDesc:
          'supprime cette dépense enregistrée car la facture est toujours impayée. Vous pourrez enregistrer le paiement une fois payée.',
        cpaLockedWarning:
          'Ce document est lié à une transaction vérifiée par un CPA et ne peut pas être modifié par un client.',
        submit: 'Confirmer le rapprochement',
        submitting: 'Rapprochement…',
        cancel: 'Annuler',
        errors: {
          issueDateInvalid: "La date d'émission doit respecter le format AAAA-MM-JJ.",
          dueDateInvalid: "La date d'échéance doit respecter le format AAAA-MM-JJ.",
          failed: 'Impossible de rapprocher la facture.',
        },
      },
      editDetails: {
        title: 'Modifier les détails du document confirmé',
        subtitle: '{{file}} · Confirmé',
        banner:
          "Les corrections maintiennent ce dossier confirmé tout en conservant les données IA d'origine et l'historique d'audit immuable. La vérification CPA facultative reste distincte et ne peut pas être modifiée ici.",
        linkedTxActionLegend: 'Transaction enregistrée liée ({{merchant}} · {{amount}})',
        syncLinkedTx: 'Mettre à jour la transaction enregistrée liée',
        syncLinkedTxDesc:
          'maintient la transaction synchronisée avec le commerçant, la date, la catégorie et le total modifiés.',
        unlinkKeepTx: 'Dissocier et conserver la transaction au grand livre',
        unlinkKeepTxDesc:
          'conserve la transaction existante intacte comme écriture non liée.',
        removeUnpaidTx: 'Supprimer la dépense non vérifiée prématurée',
        removeUnpaidTxDesc:
          "disponible lors de l'enregistrement d'une facture impayée afin qu'elle n'apparaisse pas comme dépense payée avant le paiement.",
        saveChanges: 'Enregistrer les corrections',
        saving: 'Enregistrement…',
        cancel: 'Annuler',
        errors: {
          merchantRequired: "Saisissez le nom du commerçant, du fournisseur ou de l'employeur.",
          dateRequired: 'Saisissez une date valide (AAAA-MM-JJ).',
          dueDateInvalid: "La date d'échéance doit respecter le format AAAA-MM-JJ.",
          subtotalInvalid: 'Le sous-total doit être un nombre valide non négatif.',
          taxInvalid: 'Le montant de TPS/TVH doit être un nombre valide non négatif.',
          partialPaidInvalid:
            'Pour une facture partiellement payée, saisissez un montant payé supérieur à 0 $ et inférieur au total de la facture.',
          amountPositive: 'Saisissez un total positif valide avant de sauvegarder.',
          failed: "Impossible d'enregistrer les corrections du document.",
        },
      },
      delete: {
        title: 'Supprimer le document enregistré ?',
        fileSummary: 'Fichier : {{file}}',
        linkedCountHeading: 'Transactions liées au grand livre ({{count}})',
        noLinkedTxs:
          "Aucune transaction du grand livre n'est liée à ce document. La suppression retirera définitivement le document, ses données d'extraction et le fichier du stockage privé.",
        cpaLockedWarning:
          'Ce document est vérifié par un CPA ou lié à une transaction vérifiée et ne peut pas être supprimé.',
        chooseTxHandling_one: 'Choisissez comment traiter la transaction enregistrée liée',
        chooseTxHandling_other: 'Choisissez comment traiter les transactions enregistrées liées',
        retainTitle_one: 'Supprimer le document et conserver la transaction enregistrée',
        retainTitle_other: 'Supprimer le document et conserver les transactions enregistrées',
        retainDesc_one:
          'supprime définitivement le document et dissocie la transaction afin qu’elle reste dans votre grand livre.',
        retainDesc_other:
          'supprime définitivement le document et dissocie les transactions afin qu’elles restent dans votre grand livre.',
        removeTitle_one: 'Supprimer le document et sa transaction enregistrée liée',
        removeTitle_other: 'Supprimer le document et ses transactions enregistrées liées',
        removeDesc_one:
          "supprime définitivement le document ainsi que l'écriture enregistrée non vérifiée de votre grand livre.",
        removeDesc_other:
          'supprime définitivement le document ainsi que les écritures enregistrées non vérifiées de votre grand livre.',
        auditNotice:
          "Les vérifications serveur contrôlent la propriété et protègent toutes les transactions vérifiées par un CPA. Les journaux d'audit immuables sont conservés et le fichier privé est supprimé seulement après validation.",
        cancel: 'Annuler',
        deleting: 'Suppression…',
        deleteDocAndTx: 'Supprimer le document et la transaction',
        deleteDocOnly: 'Supprimer le document',
        errors: {
          failed: 'Impossible de supprimer le document.',
        },
      },
    },
    toasts: {
      uploadLiveTitle: 'Document téléversé',
      uploadLiveDesc:
        'Enregistré en toute sécurité dans le stockage privé. Cliquez sur Extraire pour analyser avec l’IA.',
      uploadDemoTitle: 'Document téléversé',
      uploadDemoDesc:
        "Ajouté au coffre démo — cliquez sur Extraire pour lancer l'extraction IA et vérifier les champs.",
      uploadFailedTitle: 'Échec du téléversement',
      uploadFailedDesc: 'Vérifiez les paramètres de stockage et réessayez.',
      fileReadError: 'Impossible de lire le contenu du fichier.',
      bankImportDemoError:
        "L'importation de transactions de relevé bancaire nécessite un espace connecté avec la migration d'importation appliquée.",
      bankImportLiveError:
        "L'importation sécurisée de relevé bancaire nécessite d'abord d'appliquer supabase/migrations/20261122_bank_statement_import.sql.",
      bankImportEmptyError:
        'Sélectionnez au moins une transaction du relevé bancaire à importer.',
      bankImportReplayTitle: 'Relevé bancaire déjà importé',
      bankImportReplayDesc:
        "Ce lot d'importation a déjà été enregistré ; aucun doublon n'a été créé.",
      bankImportSuccessTitle_one: '{{count}} transaction du relevé bancaire importée',
      bankImportSuccessTitle_other: '{{count}} transactions du relevé bancaire importées',
      bankImportSuccessDesc:
        "Les transactions sélectionnées ont été ajoutées au grand livre. Les soldes d'ouverture et de clôture ont été exclus.",
      bankImportFailedTitle: "Échec de l'importation du relevé bancaire",
      bankImportFailedDesc:
        "Impossible d'importer les transactions sélectionnées du relevé bancaire.",
      paymentNoExtractionError: "Aucun enregistrement d'extraction n'existe pour cette facture.",
      paymentCpaLockedError:
        'Cette facture comporte déjà un paiement vérifié par un CPA et ne peut pas être modifiée ni dupliquée.',
      paymentAlreadyPaidError:
        'Cette facture est déjà marquée comme payée avec une transaction liée.',
      paymentRangeError:
        'Le montant du paiement doit être supérieur à {{min}} et au maximum {{max}}.',
      paymentRecordedTitle: 'Paiement de facture enregistré ({{status}})',
      paymentRecordedLiveDesc:
        '1 transaction liée à cette facture a été enregistrée au grand livre sans créer de doublon.',
      paymentRecordedDemoDesc:
        '1 transaction de paiement liée à cette facture a été enregistrée au grand livre.',
      paymentFailedTitle: "Échec de l'enregistrement du paiement",
      paymentFailedDesc: "Impossible d'enregistrer le paiement de la facture.",
      reconcileOnlyClientConfirmedError:
        'Seuls les documents confirmés peuvent être rapprochés ici.',
      reconcileCpaLockedError:
        'La transaction liée est vérifiée par un CPA et ne peut pas être dissociée ni supprimée.',
      reconcileSuccessTitle: 'Facture rapprochée',
      reconcileRemovedTxDesc:
        'Reclassée comme facture impayée et la dépense prématurée non vérifiée a été supprimée.',
      reconcileUnlinkedTxDesc:
        'Reclassée comme facture et la transaction existante a été dissociée tout en restant au grand livre.',
      reconcileFailedTitle: 'Échec du rapprochement',
      reconcileFailedDesc: 'Impossible de rapprocher la facture confirmée.',
      updateOwnerError:
        'Seul le client propriétaire peut modifier les détails du document confirmé.',
      updateCpaError:
        'Les documents vérifiés par un CPA sont verrouillés et ne peuvent pas être modifiés.',
      updateOnlyClientConfirmedError:
        'Seuls les documents confirmés par le client peuvent être corrigés ici.',
      updateAdminReviewedError:
        'Ce document a déjà été révisé par un conseiller et ne peut plus être modifié.',
      updateCpaTxError:
        'Ce document est lié à une transaction vérifiée par un CPA et ne peut pas être modifié.',
      updateSuccessTitle: 'Détails du document mis à jour',
      updateSavedDesc:
        "Vos corrections ont été enregistrées tout en conservant le statut confirmé et les journaux d'audit.",
      updateFailedTitle: "Impossible d'enregistrer les corrections",
      updateFailedDesc: 'Impossible de mettre à jour les détails du document confirmé.',
      deletePermissionError: "Vous n'avez pas l'autorisation de supprimer ce document.",
      deleteCpaError:
        'Les documents vérifiés par un CPA sont verrouillés et ne peuvent pas être supprimés.',
      deleteProcessingError:
        "Ce document est en cours d'analyse. Attendez la fin de l'extraction avant de le supprimer.",
      deleteAdminReviewedError:
        'Ce document a été révisé par un conseiller et ne peut pas être supprimé.',
      deleteCpaTxError:
        'Ce document est lié à une transaction vérifiée par un CPA et ne peut pas être supprimé.',
      deleteStorageQueuedTitle: 'Document supprimé ; nettoyage du fichier en file',
      deleteStorageQueuedDesc:
        "L'enregistrement du document a été supprimé, mais le nettoyage du stockage a signalé : {{error}}. Une reprise a été planifiée.",
      deleteSuccessTitle: 'Document supprimé',
      deleteSuccessWithTxDesc_one:
        'Le document et {{count}} transaction enregistrée liée ont été supprimés.',
      deleteSuccessWithTxDesc_other:
        'Le document et {{count}} transactions enregistrées liées ont été supprimés.',
      deleteSuccessKeptTxDesc_one:
        'Le document a été supprimé et {{count}} transaction enregistrée a été conservée sans lien au grand livre.',
      deleteSuccessKeptTxDesc_other:
        'Le document a été supprimé et {{count}} transactions enregistrées ont été conservées sans lien au grand livre.',
      deleteSuccessOnlyDesc: 'Document supprimé de votre coffre.',
      deleteFailedTitle: 'Impossible de supprimer le document',
      deleteFailedDesc: 'Impossible de supprimer le document.',
    },
  },
} as const;
