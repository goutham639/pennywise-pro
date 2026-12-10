import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowRight } from 'lucide-react';

export type PennyMood = 'happy' | 'thinking' | 'concerned' | 'celebrating' | 'helpful';

const PENNY_IMAGE_MAP: Record<PennyMood, { src: string; alt: string; label: string }> = {
  happy: {
    src: '/src/assets/images/penny_happy_1795136700154.jpg',
    alt: 'Penny, your AI financial companion, smiling and waving warmly',
    label: 'Happy',
  },
  thinking: {
    src: '/src/assets/images/penny_thinking_1795136700352.jpg',
    alt: 'Penny wearing small gold reading glasses while analyzing financial details',
    label: 'Analyzing',
  },
  concerned: {
    src: '/src/assets/images/penny_concerned_1795136699386.jpg',
    alt: 'Penny looking attentively at a paper receipt to highlight an item needing review',
    label: 'Needs Attention',
  },
  celebrating: {
    src: '/src/assets/images/penny_celebrating_1795136701324.jpg',
    alt: 'Penny celebrating a completed financial milestone',
    label: 'Completed',
  },
  helpful: {
    src: '/src/assets/images/penny_helpful_1795136698648.jpg',
    alt: 'Penny holding a tidy tax document folder ready to assist',
    label: 'Ready to Help',
  },
};

function PennySvgFallback({ mood, className }: { mood: PennyMood; className?: string }) {
  const { t } = useTranslation();
  return (
    <svg
      viewBox="0 0 120 120"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      role="img"
      aria-label={t(`shell.penny.alt.${mood}`, PENNY_IMAGE_MAP[mood].alt)}
    >
      <rect width="120" height="120" rx="24" fill="#F7F5EF" />
      {/* Gold sprout */}
      <path d="M60 28 C60 19, 69 16, 68 23 C67 27, 62 26, 62 22" stroke="#D9B66F" strokeWidth="4" strokeLinecap="round" />
      {/* Forest green rounded maple silhouette */}
      <path
        d="M60 28 C72 28, 78 38, 86 42 C96 47, 94 60, 86 67 C91 77, 81 89, 69 89 L68 96 C68 99, 62 99, 62 96 L62 91 L58 91 L58 96 C58 99, 52 99, 52 96 L51 89 C39 89, 29 77, 34 67 C26 60, 24 47, 34 42 C42 38, 48 28, 60 28 Z"
        fill="#173D35"
      />
      {/* Warm cream face */}
      <circle cx="60" cy="57" r="19" fill="#F7F5EF" />
      {/* Coral neckerchief */}
      <path d="M43 74 Q60 82 77 74" stroke="#F4A28C" strokeWidth="5.5" strokeLinecap="round" />
      <circle cx="60" cy="78" r="3.8" fill="#F4A28C" />
      {/* Cheeks */}
      <ellipse cx="47" cy="61" rx="3.8" ry="2.3" fill="#F4A28C" opacity="0.85" />
      <ellipse cx="73" cy="61" rx="3.8" ry="2.3" fill="#F4A28C" opacity="0.85" />
      {/* Eyes & expression */}
      {mood === 'celebrating' ? (
        <>
          <path d="M49 55 Q52.5 51 56 55" stroke="#2D241E" strokeWidth="2.5" strokeLinecap="round" />
          <path d="M64 55 Q67.5 51 71 55" stroke="#2D241E" strokeWidth="2.5" strokeLinecap="round" />
          <path d="M55 61 Q60 66 65 61" stroke="#2D241E" strokeWidth="2.4" strokeLinecap="round" />
        </>
      ) : mood === 'concerned' ? (
        <>
          <circle cx="52" cy="56" r="2.8" fill="#2D241E" />
          <circle cx="68" cy="56" r="2.8" fill="#2D241E" />
          <path d="M56 64 Q60 61 64 64" stroke="#2D241E" strokeWidth="2.2" strokeLinecap="round" />
        </>
      ) : (
        <>
          <circle cx="52" cy="55" r="3.2" fill="#2D241E" />
          <circle cx="68" cy="55" r="3.2" fill="#2D241E" />
          <circle cx="51" cy="54" r="1" fill="#FFFFFF" />
          <circle cx="67" cy="54" r="1" fill="#FFFFFF" />
          <path d="M56 61 Q60 65 64 61" stroke="#2D241E" strokeWidth="2.3" strokeLinecap="round" />
        </>
      )}
      {mood === 'thinking' && (
        <>
          <circle cx="52" cy="55" r="6" stroke="#D9B66F" strokeWidth="1.6" />
          <circle cx="68" cy="55" r="6" stroke="#D9B66F" strokeWidth="1.6" />
          <line x1="58" y1="55" x2="62" y2="55" stroke="#D9B66F" strokeWidth="1.6" />
        </>
      )}
    </svg>
  );
}

const SIZE_CLASSES = {
  xs: 'h-9 w-9',
  sm: 'h-12 w-12',
  md: 'h-16 w-16',
  lg: 'h-24 w-24',
  xl: 'h-44 w-44 sm:h-52 sm:w-52',
} as const;

const RADIUS_CLASSES = {
  xs: 'rounded-xl',
  sm: 'rounded-2xl',
  md: 'rounded-2xl',
  lg: 'rounded-3xl',
  xl: 'rounded-[28px]',
} as const;

/** Small Santa hat perched on the frame's corner; only visible in festive mode. */
function SantaHat() {
  return (
    <svg
      viewBox="0 0 64 56"
      aria-hidden="true"
      className="penny-santa-hat pointer-events-none absolute -right-[18%] -top-[26%] z-10 hidden w-[58%] rotate-[18deg] drop-shadow-[0_2px_3px_rgba(0,0,0,0.18)] festive:block"
    >
      {/* hat body */}
      <path d="M8 42 C14 22, 30 6, 46 8 C54 9, 58 16, 56 24 C52 20, 46 20, 44 26 L50 42 Z" fill="#9B1B30" />
      <path d="M30 14 C36 10, 44 9, 50 12" stroke="#B8293F" strokeWidth="3" strokeLinecap="round" fill="none" />
      {/* fur brim */}
      <rect x="4" y="38" width="50" height="12" rx="6" fill="#F7F5EF" />
      {/* pom-pom */}
      <circle cx="56" cy="26" r="6.5" fill="#F7F5EF" />
    </svg>
  );
}

export function PennyMascot({
  mood,
  size = 'md',
  float = false,
  className = '',
}: {
  mood: PennyMood;
  size?: keyof typeof SIZE_CLASSES;
  float?: boolean;
  className?: string;
}) {
  const { t } = useTranslation();
  const [imgFailed, setImgFailed] = useState(false);
  const meta = PENNY_IMAGE_MAP[mood];
  const altText = t(`shell.penny.alt.${mood}`, meta.alt);

  return (
    <div
      className={`relative shrink-0 ${SIZE_CLASSES[size]} ${
        float ? 'penny-gentle-float' : ''
      } ${className}`}
    >
      <div
        className={`h-full w-full overflow-hidden border border-[#E5E1D8] bg-[#F7F5EF] shadow-xs dark:border-[#243C35] dark:bg-[#192F29] ${RADIUS_CLASSES[size]}`}
      >
        {imgFailed ? (
          <PennySvgFallback mood={mood} className="h-full w-full" />
        ) : (
          <img
            src={meta.src}
            alt={altText}
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="h-full w-full object-cover"
          />
        )}
      </div>
      {size !== 'xs' && <SantaHat />}
    </div>
  );
}

export function PennyNote({
  mood,
  title,
  message,
  actionLabel,
  onAction,
  tone = 'default',
}: {
  mood: PennyMood;
  title?: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  tone?: 'default' | 'warm' | 'sage';
}) {
  const surfaceClass =
    tone === 'warm'
      ? 'border-[#F0D5C8] bg-[#FDF6F2] dark:border-[#4A332B] dark:bg-[#231B18]'
      : tone === 'sage'
        ? 'border-[#D4E0D4] bg-[#F2F6F2] dark:border-[#243E37] dark:bg-[#142722]'
        : 'border-[#E5E1D8] bg-white dark:border-[#223A34] dark:bg-[#132420]';

  return (
    <div className={`flex flex-col gap-3 rounded-2xl border p-4 sm:flex-row sm:items-center sm:justify-between ${surfaceClass}`}>
      <div className="flex items-center gap-3.5">
        <PennyMascot mood={mood} size="sm" />
        <div className="min-w-0">
          {title && (
            <p className="font-display text-sm font-semibold text-[#173D35] dark:text-[#F4F2EC]">
              {title}
            </p>
          )}
          <p className="text-sm leading-relaxed text-[#46524D] dark:text-[#C5D2CB]">{message}</p>
        </div>
      </div>

      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="inline-flex items-center justify-center gap-1.5 self-start rounded-xl bg-[#173D35] px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-[#1F5146] sm:self-center dark:bg-[#2A6B5C] dark:hover:bg-[#34806E] whitespace-nowrap shrink-0"
        >
          <span>{actionLabel}</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}
