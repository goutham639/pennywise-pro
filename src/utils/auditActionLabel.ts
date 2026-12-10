import type { TFunction } from 'i18next';

// Audit rows store raw action ids (e.g. "document_ai_extracted"). Known ids get a proper
// EN/FR label; unknown ones fall back to a readable version with "AI" kept in capitals.
export function auditActionLabel(action: string, t: TFunction): string {
  const fallback = action
    .split('_')
    .map((w) => (w.toLowerCase() === 'ai' ? 'AI' : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ');
  return t(`auditActions.${action}`, fallback);
}
