import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  ExternalLink,
  Loader2,
  Send,
} from 'lucide-react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkBreaks from 'remark-breaks';
import type { ChatMessage } from '../../types';
import { getCraReferenceUrl } from '../../utils/finance';
import { PennyMascot } from '../shared/PennyMascot';

function isSafeHttpUrl(href: string | undefined): boolean {
  if (!href) return false;
  try {
    const parsed = new URL(href);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

const ASSISTANT_MARKDOWN_COMPONENTS: Components = {
  p: ({ children }) => <p className="mb-2 last:mb-0">{children}</p>,
  strong: ({ children }) => (
    <strong className="font-semibold text-[#173D35] dark:text-[#F4F2EC]">{children}</strong>
  ),
  em: ({ children }) => <em className="italic">{children}</em>,
  ul: ({ children }) => (
    <ul className="my-2 list-disc space-y-1 pl-5 first:mt-0 last:mb-0">{children}</ul>
  ),
  ol: ({ children }) => (
    <ol className="my-2 list-decimal space-y-1 pl-5 first:mt-0 last:mb-0">{children}</ol>
  ),
  li: ({ children }) => <li className="leading-relaxed">{children}</li>,
  h1: ({ children }) => (
    <p className="mb-1.5 mt-3 text-sm font-semibold text-[#173D35] first:mt-0 dark:text-[#F4F2EC]">
      {children}
    </p>
  ),
  h2: ({ children }) => (
    <p className="mb-1.5 mt-3 text-sm font-semibold text-[#173D35] first:mt-0 dark:text-[#F4F2EC]">
      {children}
    </p>
  ),
  h3: ({ children }) => (
    <p className="mb-1 mt-2.5 text-sm font-semibold text-[#173D35] first:mt-0 dark:text-[#F4F2EC]">
      {children}
    </p>
  ),
  h4: ({ children }) => (
    <p className="mb-1 mt-2 text-sm font-semibold text-[#173D35] first:mt-0 dark:text-[#F4F2EC]">
      {children}
    </p>
  ),
  code: ({ children }) => (
    <code className="rounded bg-[#EAE6DD] px-1 py-0.5 tabular-nums text-xs text-[#173D35] dark:bg-[#19302A] dark:text-[#E5ECE8]">
      {children}
    </code>
  ),
  a: ({ href, children }) =>
    isSafeHttpUrl(href) ? (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="font-medium text-[#173D35] underline decoration-[#173D35]/40 hover:decoration-[#173D35] dark:text-[#D9B66F] dark:decoration-[#D9B66F]/40"
      >
        {children}
      </a>
    ) : (
      <span>{children}</span>
    ),
};

interface TaxAssistantViewProps {
  messages: ChatMessage[];
  initialPrompt?: string | null;
  onConsumeInitialPrompt?: () => void;
  prefillPrompt?: string | null;
  onConsumePrefillPrompt?: () => void;
  onSendMessage: (text: string) => Promise<void>;
}

const QUICK_ACTIONS = [
  {
    label: 'Analyze my spending',
    prompt: 'Analyze my recorded spending by category and highlight where most of my CAD expenses are going.',
  },
  {
    label: 'Summarize my income',
    prompt: 'Summarize my recorded and verified Canadian income based strictly on my current ledger totals.',
  },
  {
    label: 'Explain tax deductions',
    prompt: 'Explain common Canadian tax deductions (such as RRSP, home office Form T2200, and Form T2125 business expenses) and what supporting documents the CRA requires.',
  },
  {
    label: 'Check T4 & filing dates',
    prompt: 'What do T4 Box 14 and Box 22 mean, and what are the key CRA filing and RRSP deadlines?',
  },
];

export function TaxAssistantView({
  messages,
  initialPrompt,
  onConsumeInitialPrompt,
  prefillPrompt,
  onConsumePrefillPrompt,
  onSendMessage,
}: TaxAssistantViewProps) {
  const { t, i18n } = useTranslation();
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const messagesContainerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const hasMountedRef = useRef(false);
  const consumedPromptRef = useRef<string | null>(null);

  const quickActions = [
    {
      label: t('assistantPage.quickActions.spend'),
      prompt: t('assistantPage.quickActions.spendPrompt'),
    },
    {
      label: t('assistantPage.quickActions.income'),
      prompt: t('assistantPage.quickActions.incomePrompt'),
    },
    {
      label: t('assistantPage.quickActions.deductions'),
      prompt: t('assistantPage.quickActions.deductionsPrompt'),
    },
    {
      label: t('assistantPage.quickActions.filing'),
      prompt: t('assistantPage.quickActions.filingPrompt'),
    },
  ];

  useEffect(() => {
    const container = messagesContainerRef.current;
    if (!container) return;
    container.scrollTo({
      top: container.scrollHeight,
      behavior: hasMountedRef.current ? 'smooth' : 'auto',
    });
    hasMountedRef.current = true;
  }, [messages.length, sending]);

  const handleSend = async (promptText?: string) => {
    const text = (promptText ?? input).trim();
    if (!text || sending) return;
    setErrorMsg(null);
    if (!promptText) setInput('');
    setSending(true);
    try {
      await onSendMessage(text);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('assistantPage.toasts.errorResponse'));
    } finally {
      setSending(false);
    }
  };

  useEffect(() => {
    if (initialPrompt && consumedPromptRef.current !== initialPrompt && !sending) {
      consumedPromptRef.current = initialPrompt;
      onConsumeInitialPrompt?.();
      void handleSend(initialPrompt);
    }
  }, [initialPrompt, onConsumeInitialPrompt, sending]);

  useEffect(() => {
    if (prefillPrompt) {
      setInput(prefillPrompt);
      onConsumePrefillPrompt?.();
      requestAnimationFrame(() => {
        inputRef.current?.focus();
      });
    }
  }, [prefillPrompt, onConsumePrefillPrompt]);

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-3xl border border-[#E5E1D8] bg-white shadow-xs dark:border-[#223A34] dark:bg-[#132420]">
      {/* Internally Scrollable Message Thread */}
      <div
        ref={messagesContainerRef}
        className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5 sm:p-6"
      >
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center">
            <PennyMascot mood="happy" size="lg" />
            <h2 className="mt-4 font-display text-base font-semibold text-[#173D35] dark:text-[#F4F2EC]">
              {t('assistantPage.greeting')}
            </h2>
            <p className="mt-1.5 max-w-md text-sm text-[#56615C] dark:text-[#A5B9A5]">
              {t('assistantPage.greetingSubtitle')}
            </p>
          </div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex items-start gap-3 ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              {msg.role === 'assistant' && <PennyMascot mood="helpful" size="xs" className="mt-0.5" />}

              <div
                className={`max-w-[85%] rounded-2xl px-4 py-3.5 text-sm leading-relaxed sm:max-w-[78%] ${
                  msg.role === 'user'
                    ? 'bg-[#173D35] text-white dark:bg-[#2A6B5C]'
                    : 'border border-[#EAE6DD] bg-[#FAF8F4] text-[#1E2421] dark:border-[#223A34] dark:bg-[#0F1E1A] dark:text-[#F4F2EC]'
                }`}
              >
                {msg.role === 'assistant' ? (
                  <div className="break-words">
                    <ReactMarkdown
                      remarkPlugins={[remarkBreaks]}
                      skipHtml
                      components={ASSISTANT_MARKDOWN_COMPONENTS}
                    >
                      {msg.content}
                    </ReactMarkdown>
                  </div>
                ) : (
                  <div className="whitespace-pre-wrap">{msg.content}</div>
                )}

                {msg.role === 'assistant' && msg.citations && msg.citations.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {msg.citations.map((ref) => (
                      <a
                        key={ref.id}
                        href={getCraReferenceUrl(ref, i18n.language)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-md border border-[#E2DDD2] bg-white px-2 py-0.5 text-[11px] font-medium text-[#173D35] transition-colors hover:border-[#173D35]/40 hover:bg-[#F3F0E8] dark:border-[#253E37] dark:bg-[#132420] dark:text-[#D9B66F] dark:hover:border-[#D9B66F]/40 dark:hover:bg-[#1A312B]"
                      >
                        <span>{(i18n.language.startsWith('fr') && ref.titleFr) ? ref.titleFr : ref.title}</span>
                        <ExternalLink className="h-2.5 w-2.5 shrink-0 opacity-75" />
                      </a>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))
        )}

        {sending && (
          <div className="flex items-center gap-3 text-xs text-[#56615C] dark:text-[#A5B9A5]">
            <PennyMascot mood="thinking" size="xs" />
            <span className="inline-flex items-center gap-1.5">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#173D35] dark:text-[#D9B66F]" />
              {t('assistantPage.thinking')}
            </span>
          </div>
        )}
      </div>

      {/* Pinned Bottom Area: Suggestion Chips + Composer + Muted Line */}
      <div className="shrink-0 border-t border-[#EFECE3] bg-white dark:border-[#1E352F] dark:bg-[#132420]">
        <div className="px-4 pt-3 pb-2.5 sm:px-5">
          <div className="flex flex-wrap gap-2">
            {quickActions.map((action) => (
              <button
                key={action.label}
                type="button"
                disabled={sending}
                onClick={() => handleSend(action.prompt)}
                className="rounded-xl border border-[#E5E1D8] bg-[#FAF8F4] px-3 py-1.5 text-left text-xs font-medium text-[#173D35] transition-colors hover:border-[#173D35]/40 hover:bg-[#F0ECE3] disabled:opacity-50 dark:border-[#243D36] dark:bg-[#0F1E1A] dark:text-[#D9E6DF] dark:hover:bg-[#1A312B] whitespace-nowrap"
              >
                {action.label}
              </button>
            ))}
          </div>
        </div>

        {errorMsg && (
          <div className="mx-4 mb-2 flex items-start gap-2 rounded-xl border border-[#F0C7BF] bg-[#FDF3F0] px-3 py-2 text-xs text-[#98362B] sm:mx-5 dark:border-[#5C2D26] dark:bg-[#2A1714] dark:text-[#F4A28C]">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        <div className="px-4 pb-3 sm:px-5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSend();
            }}
            className="flex items-center gap-2"
          >
            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={sending}
              placeholder={t('assistantPage.inputPlaceholder')}
              className="flex-1 rounded-xl border border-[#DDD8CE] bg-white px-3.5 py-2.5 text-sm text-[#1E2421] placeholder:text-[#8E9792] focus:border-[#173D35] focus:outline-none dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-[#F4F2EC]"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#173D35] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#1F5146] disabled:opacity-50 dark:bg-[#2A6B5C] dark:hover:bg-[#34806E] whitespace-nowrap"
            >
              <Send className="h-4 w-4" />
              {t('assistantPage.askButton')}
            </button>
          </form>

          <p className="mt-2 text-center text-[11px] text-[#7B8681] dark:text-[#8DA198]">
            {t('assistantPage.disclaimer')}
          </p>
        </div>
      </div>
    </div>
  );
}
