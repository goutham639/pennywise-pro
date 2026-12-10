import type { CraReference } from '../types';

export const CRA_REFERENCES: CraReference[] = [
  {
    id: 'cra-t4',
    title: 'T4 Statement of Remuneration Paid',
    titleFr: 'État de la rémunération payée (T4)',
    taxYear: '2025 / 2026',
    category: 'Employment Income',
    url: 'https://www.canada.ca/en/revenue-agency/services/tax/individuals/topics/about-your-tax-return/tax-return/completing-a-tax-return/tax-slips/understand-your-tax-slips/t4-slips/t4-statement-remuneration-paid.html',
    urlFr: 'https://www.canada.ca/fr/agence-revenu/services/impot/particuliers/sujets/tout-votre-declaration-revenus/declaration-revenus/remplir-declaration-revenus/feuillets-impot/comprendre-feuillets-impot/feuillets-t4/t4-etat-remuneration-versee.html',
    summary:
      'Explains T4 slip boxes including Box 14 (Employment Income), Box 22 (Income Tax Deducted), Boxes 16/16A (CPP/CPP2), and Box 18 (EI Premiums).',
    summaryFr:
      "Explique les cases du feuillet T4, notamment la case 14 (Revenus d'emploi), la case 22 (Impôt sur le revenu retenu), les cases 16/16A (RPC/RPC2) et la case 18 (Cotisations à l'AE).",
  },
  {
    id: 'cra-business-expenses',
    title: 'Business Expenses (Form T2125)',
    titleFr: "Dépenses d'entreprise (formulaire T2125)",
    taxYear: '2025 / 2026',
    category: 'Self-Employment',
    url: 'https://www.canada.ca/en/revenue-agency/services/tax/businesses/topics/sole-proprietorships-partnerships/business-expenses.html',
    urlFr: 'https://www.canada.ca/fr/agence-revenu/services/impot/entreprises/sujets/entreprise-individuelle-associes/depenses-entreprise.html',
    summary:
      'Outlines reasonable current expenses incurred to earn business income, supporting receipt requirements, and the 6-year CRA record retention rule.',
    summaryFr:
      "Décrit les dépenses courantes raisonnables engagées pour tirer un revenu d'entreprise, les exigences relatives aux reçus justificatifs et la règle de conservation des dossiers de 6 ans de l'ARC.",
  },
  {
    id: 'cra-meals-entertainment',
    title: 'Meals and Entertainment (allowable part only)',
    titleFr: 'Repas et frais de représentation (partie admissible seulement)',
    taxYear: '2025 / 2026',
    category: 'Self-Employment',
    url: 'https://www.canada.ca/en/revenue-agency/services/tax/businesses/topics/sole-proprietorships-partnerships/business-expenses.html#mealsandentertainmentallowablepartonly',
    urlFr: 'https://www.canada.ca/fr/agence-revenu/services/impot/entreprises/sujets/entreprise-individuelle-associes/depenses-entreprise.html#repas',
    summary:
      'Generally only 50% of the lesser of the amount spent or a reasonable amount for business meals, beverages, and entertainment is deductible, including while travelling; exceptions include costs billed to a client on the invoice and events for all employees; keep receipts and note the business purpose.',
    summaryFr:
      "Généralement, seulement 50 % du montant le moins élevé entre la dépense réelle ou un montant raisonnable pour les repas d'affaires, les boissons et les divertissements est déductible; conservez les reçus et notez l'objet commercial.",
  },
  {
    id: 'cra-rrsp',
    title: 'RRSP Contributions & Deduction Limit',
    titleFr: 'Cotisations au REER et plafond de déduction',
    taxYear: '2025 / 2026',
    category: 'Registered Plans',
    url: 'https://www.canada.ca/en/revenue-agency/services/tax/individuals/topics/rrsps-related-plans/registered-retirement-savings-plan-rrsp.html',
    urlFr: 'https://www.canada.ca/fr/agence-revenu/services/impot/particuliers/sujets/regimes-epargne-retraite-rer/regime-enregistrement-epargne-retraite-reer.html',
    summary:
      'Details annual RRSP deduction limits (18% of prior-year earned income up to the CRA annual cap plus unused room from your Notice of Assessment).',
    summaryFr:
      "Détaille les plafonds annuels de déduction au REER (18 % du revenu gagné de l'année précédente jusqu'au plafond annuel de l'ARC plus les droits inutilisés de votre avis de cotisation).",
  },
  {
    id: 'cra-tfsa',
    title: 'Tax-Free Savings Account (TFSA)',
    titleFr: "Compte d'épargne libre d'impôt (CELI)",
    taxYear: '2025 / 2026',
    category: 'Registered Plans',
    url: 'https://www.canada.ca/en/revenue-agency/services/tax/individuals/topics/tax-free-savings-account.html',
    urlFr: 'https://www.canada.ca/fr/agence-revenu/services/impot/particuliers/sujets/compte-epargne-libre-impot.html',
    summary:
      'Explains TFSA contribution room, non-deductible contributions, tax-free growth, and withdrawal re-contribution rules.',
    summaryFr:
      'Explique les droits de cotisation au CELI, les cotisations non déductibles, la croissance libre d’impôt et les règles relatives aux retraits et réadmissions.',
  },
  {
    id: 'cra-home-office',
    title: 'Workspace-in-the-Home Expenses (T2200)',
    titleFr: "Frais d'utilisation de l'espace de travail à domicile (T2200)",
    taxYear: '2025 / 2026',
    category: 'Deductions',
    url: 'https://www.canada.ca/en/revenue-agency/services/tax/individuals/topics/about-your-tax-return/tax-return/completing-a-tax-return/deductions-credits-expenses/line-22900-other-employment-expenses/work-space-home-expenses.html',
    urlFr: 'https://www.canada.ca/fr/agence-revenu/services/impot/particuliers/sujets/tout-votre-declaration-revenus/declaration-revenus/remplir-declaration-revenus/deductions-credits-depenses/ligne-22900-autres-frais-emploi/frais-bureau-domicile.html',
    summary:
      'Covers employee eligibility criteria, employer-certified Form T2200 requirements, and workspace area proration rules.',
    summaryFr:
      "Couvre les critères d'admissibilité des employés, les exigences relatives au formulaire T2200 certifié par l'employeur et les règles de calcul de l'espace de travail.",
  },
  {
    id: 'cra-medical',
    title: 'Eligible Medical Expenses (Lines 33099 / 33199)',
    titleFr: 'Frais médicaux admissibles (lignes 33099 / 33199)',
    taxYear: '2025 / 2026',
    category: 'Tax Credits',
    url: 'https://www.canada.ca/en/revenue-agency/services/tax/individuals/topics/about-your-tax-return/tax-return/completing-a-tax-return/deductions-credits-expenses/lines-33099-33199-eligible-medical-expenses-you-claim-on-your-tax-return.html',
    urlFr: 'https://www.canada.ca/fr/agence-revenu/services/impot/particuliers/sujets/tout-votre-declaration-revenus/declaration-revenus/remplir-declaration-revenus/deductions-credits-depenses/lignes-33099-33199-frais-medicals-admissibles.html',
    summary:
      'Defines eligible medical expenses, the 12-month claim period rule, and the 3% of net income / annual threshold calculation.',
    summaryFr:
      'Définit les frais médicaux admissibles, la règle de la période de 12 mois et le calcul du seuil de 3 % du revenu net ou du montant annuel maximal.',
  },
  {
    id: 'cra-gst-hst',
    title: 'GST/HST Small Supplier Threshold ($30,000)',
    titleFr: 'Seuil du petit fournisseur de la TPS/TVH (30 000 $)',
    taxYear: '2025 / 2026',
    category: 'GST / HST',
    url: 'https://www.canada.ca/en/revenue-agency/services/tax/businesses/topics/gst-hst-businesses/when-register-charge.html',
    urlFr: 'https://www.canada.ca/fr/agence-revenu/services/impot/entreprises/sujets/tps-tvh-entreprises/inscrire-facturer.html',
    summary:
      'Explains when sole proprietors and contractors must register for, collect, and remit GST/HST after exceeding $30,000 in taxable supplies.',
    summaryFr:
      "Explique quand les propriétaires uniques et les entrepreneurs doivent s'inscrire, percevoir et verser la TPS/TVH après avoir dépassé 30 000 $ de fournitures taxables.",
  },
  {
    id: 'cra-deadlines',
    title: 'Filing & Payment Due Dates for Individuals',
    titleFr: 'Dates limites de production et de paiement pour les particuliers',
    taxYear: '2025 / 2026',
    category: 'Compliance',
    url: 'https://www.canada.ca/en/revenue-agency/services/tax/individuals/topics/important-dates-individuals.html',
    urlFr: 'https://www.canada.ca/fr/agence-revenu/services/impot/particuliers/sujets/dates-importantes-particuliers.html',
    summary:
      'April 30 filing and payment deadline for most individuals; June 15 filing deadline for self-employed individuals (balance owing still due April 30).',
    summaryFr:
      "Date limite de production et de paiement du 30 avril pour la plupart des particuliers; date limite de production du 15 juin pour les travailleurs autonomes (solde d'impôt payable au plus tard le 30 avril).",
  },
];

export const INCOME_CATEGORIES = [
  'Employment Income',
  'Freelance / Consulting',
  'Investment Income',
  'Rental Income',
  'Other Income',
] as const;

export const EXPENSE_CATEGORIES = [
  'Home Office & Utilities',
  'Software & Subscriptions',
  'Office Supplies',
  'Professional Fees',
  'Meals & Client Meetings',
  'Travel & Transit',
  'Equipment & Hardware',
  'Medical Expenses',
  'Insurance & Licensing',
  'Other Expense',
] as const;

export const DEDUCTION_CREDIT_CATEGORIES = [
  'RRSP Contributions',
  'Charitable Donations',
] as const;

export const CANADIAN_PROVINCES = [
  { code: 'AB', name: 'Alberta' },
  { code: 'BC', name: 'British Columbia' },
  { code: 'MB', name: 'Manitoba' },
  { code: 'NB', name: 'New Brunswick' },
  { code: 'NL', name: 'Newfoundland and Labrador' },
  { code: 'NS', name: 'Nova Scotia' },
  { code: 'NT', name: 'Northwest Territories' },
  { code: 'NU', name: 'Nunavut' },
  { code: 'ON', name: 'Ontario' },
  { code: 'PE', name: 'Prince Edward Island' },
  { code: 'QC', name: 'Quebec' },
  { code: 'SK', name: 'Saskatchewan' },
  { code: 'YT', name: 'Yukon' },
] as const;

export const APPOINTMENT_TIME_SLOTS = [
  '09:00',
  '09:30',
  '10:00',
  '10:30',
  '11:00',
  '11:30',
  '13:00',
  '13:30',
  '14:00',
  '14:30',
  '15:00',
  '15:30',
  '16:00',
  '16:30',
] as const;
