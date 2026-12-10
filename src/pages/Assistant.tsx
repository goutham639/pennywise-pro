import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BookOpen, ExternalLink, Trash2, X } from 'lucide-react';
import { TaxAssistantView } from '../components/client/TaxAssistantView';
import { PageHeader } from '../components/shared/PageHeader';
import { PageActionsSlot } from '../components/layout/TopBarContext';
import { ConfirmDialog } from '../components/shared/UiPrimitives';
import { CRA_REFERENCES } from '../data/craReferences';
import { supabase } from '../lib/supabase';
import { getCraReferenceUrl } from '../utils/finance';
import type { AppMode, ChatMessage, ToastItem, UserProfile } from '../types';

export interface AssistantPageProps {
  mode: AppMode;
  currentUser: UserProfile;
  messages: ChatMessage[];
  initialPrompt: string | null;
  onConsumeInitialPrompt: () => void;
  prefillPrompt?: string | null;
  onConsumePrefillPrompt?: () => void;
  onSendMessage: (text: string) => Promise<void>;
  setChatMessages: React.Dispatch<React.SetStateAction<ChatMessage[]>>;
  pushToast: (type: ToastItem['type'], title: string, description?: string) => void;
}

export function Assistant({
  mode,
  currentUser,
  messages,
  initialPrompt,
  onConsumeInitialPrompt,
  prefillPrompt,
  onConsumePrefillPrompt,
  onSendMessage,
  setChatMessages,
  pushToast,
}: AssistantPageProps) {
  const { t, i18n } = useTranslation();
  const [confirmClear, setConfirmClear] = useState(false);
  const [sourcesOpen, setSourcesOpen] = useState(false);

  useEffect(() => {
    if (!sourcesOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSourcesOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [sourcesOpen]);

  const handleClearChat = async () => {
    if (mode === 'live' && supabase) {
      await supabase.from('chat_messages').delete().eq('user_id', currentUser.id);
    }
    setChatMessages((prev) => prev.filter((m) => m.user_id !== currentUser.id));
    pushToast('success', t('assistantPage.toasts.clearSuccess'));
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-hidden">
      <PageHeader
        title={t('assistantPage.title')}
        className="shrink-0"
        actions={
          <>
            <button
              type="button"
              onClick={() => setSourcesOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#DDD8CE] bg-white px-3.5 py-2 text-xs font-medium text-[#173D35] transition-colors hover:bg-[#EFECE3] dark:border-[#2A443D] dark:bg-[#132420] dark:text-[#F4F2EC] dark:hover:bg-[#1F3A34] whitespace-nowrap"
            >
              <BookOpen className="h-3.5 w-3.5" />
              {t('assistantPage.sources')}
            </button>
            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#DDD8CE] bg-white px-3.5 py-2 text-xs font-medium text-[#3C4641] transition-colors hover:bg-[#EFECE3] dark:border-[#2A443D] dark:bg-[#132420] dark:text-[#E5ECE8] dark:hover:bg-[#1F3A34] whitespace-nowrap"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {t('assistantPage.clearConversation')}
              </button>
            )}
          </>
        }
      />

      <div className="flex items-center justify-end">
        <PageActionsSlot />
      </div>

      <TaxAssistantView
        messages={messages}
        initialPrompt={initialPrompt}
        onConsumeInitialPrompt={onConsumeInitialPrompt}
        prefillPrompt={prefillPrompt}
        onConsumePrefillPrompt={onConsumePrefillPrompt}
        onSendMessage={onSendMessage}
      />

      {/* CRA Reference Library Slide-Over Panel */}
      {sourcesOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            className="fixed inset-0 bg-[#0D1916]/45 backdrop-blur-[2px]"
            onClick={() => setSourcesOpen(false)}
            aria-hidden="true"
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-labelledby="cra-sources-title"
            className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-[#E5E1D8] bg-white shadow-2xl dark:border-[#223A34] dark:bg-[#132420]"
          >
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[#EFECE3] px-5 py-4 dark:border-[#1E352F]">
              <div className="flex items-center gap-2">
                <BookOpen className="h-4 w-4 text-[#173D35] dark:text-[#D9B66F]" />
                <h2
                  id="cra-sources-title"
                  className="font-display text-sm font-semibold text-[#173D35] dark:text-[#F4F2EC]"
                >
                  {t('assistantPage.craLibrary')}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSourcesOpen(false)}
                aria-label={t('assistantPage.closeSources')}
                className="rounded-lg p-1.5 text-[#56615C] transition-colors hover:bg-[#F7F5EF] hover:text-[#173D35] dark:text-[#A5B9A5] dark:hover:bg-[#1C332D] dark:hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto p-5">
              <ul className="space-y-4">
                {CRA_REFERENCES.map((ref) => (
                  <li
                    key={ref.id}
                    className="border-b border-[#F2EFE8] pb-4 last:border-b-0 last:pb-0 dark:border-[#1B312B]"
                  >
                    <a
                      href={getCraReferenceUrl(ref, i18n.language)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-start gap-1 text-sm font-medium text-[#173D35] hover:underline dark:text-[#F4F2EC] dark:hover:text-[#D9B66F]"
                    >
                      <span>{(i18n.language.startsWith('fr') && ref.titleFr) ? ref.titleFr : ref.title}</span>
                      <ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    </a>
                    <p className="mt-0.5 text-[11px] text-[#6B7671] dark:text-[#A5B9A5]">
                      {ref.category} · Tax Years {ref.taxYear}
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-[#56615C] dark:text-[#B3C1BA]">
                      {(i18n.language.startsWith('fr') && ref.summaryFr) ? ref.summaryFr : ref.summary}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          </aside>
        </div>
      )}

      <ConfirmDialog
        open={confirmClear}
        title={t('assistantPage.clearTitle')}
        description={t('assistantPage.clearDescription')}
        confirmLabel={t('assistantPage.clearMessages')}
        destructive
        onCancel={() => setConfirmClear(false)}
        onConfirm={async () => {
          setConfirmClear(false);
          await handleClearChat();
        }}
      />
    </div>
  );
}

export default Assistant;
