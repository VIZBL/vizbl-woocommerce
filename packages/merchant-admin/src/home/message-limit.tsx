import { useTranslation } from 'react-i18next';
import { InputGroupButton } from '@/components/ui/input-group';
import { Popover, PopoverContent, PopoverDescription, PopoverHeader, PopoverTitle, PopoverTrigger } from '@/components/ui/popover';
import { Progress, ProgressLabel } from '@/components/ui/progress';

/** How long a pointer rests on the badge before its card opens, in milliseconds. */
const HOVER_DELAY = 150;
/** The ring's radius in its 16-unit drawing, and the length of its full circle. */
const RING_RADIUS = 6;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

/**
 * When the day's count starts over: the server counts the merchant's messages from midnight UTC
 * (`assistantUsageToday`), so the next reset is the next midnight UTC.
 */
export function nextReset(now: Date): Date {
  const next = new Date(now);
  next.setUTCHours(24, 0, 0, 0);
  return next;
}

/** The day's share used, as an arc around a faint ring; the words beside it carry the number. */
function UsageRing({ used, limit }: { used: number; limit: number }) {
  const share = limit > 0 ? Math.min(used / limit, 1) : 1;
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3.5 -rotate-90">
      <circle cx="8" cy="8" r={RING_RADIUS} fill="none" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2" />
      <circle
        cx="8"
        cy="8"
        r={RING_RADIUS}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeDasharray={`${share * RING_LENGTH} ${RING_LENGTH}`}
      />
    </svg>
  );
}

/**
 * The assistant's daily limit, without selling anything (spec v3, Р2: no billing of the app's own):
 * a badge with what is left, and a card on hover or click that says what counts, how much of the day
 * is used and when it starts over (AI Elements' Context: a card with a progress bar).
 */
export function MessageLimit({ used, limit }: { used: number; limit: number }) {
  const { t, i18n } = useTranslation();
  const left = Math.max(limit - used, 0);
  const reset = new Intl.DateTimeFormat(i18n.language, { timeStyle: 'short' }).format(nextReset(new Date()));
  return (
    <Popover>
      <PopoverTrigger
        openOnHover
        delay={HOVER_DELAY}
        render={<InputGroupButton size="xs" variant="ghost" className="rounded-full text-caption font-normal text-muted-foreground tabular-nums" />}
      >
        <UsageRing used={used} limit={limit} />
        {t('assistant.left', { count: left })}
      </PopoverTrigger>
      <PopoverContent side="top" align="start" className="w-72 gap-3">
        <PopoverHeader>
          <PopoverTitle>{t('assistant.usage.title')}</PopoverTitle>
          <PopoverDescription className="text-pretty">{t('assistant.usage.hint', { limit })}</PopoverDescription>
        </PopoverHeader>
        <Progress value={Math.min(used, limit)} max={limit} className="gap-2">
          <ProgressLabel className="font-normal text-muted-foreground">{t('assistant.usage.used')}</ProgressLabel>
          <span className="ms-auto text-sm tabular-nums">{t('assistant.usage.count', { used, limit })}</span>
        </Progress>
        <p className="text-sm text-muted-foreground text-pretty">{t('assistant.usage.reset', { time: reset })}</p>
      </PopoverContent>
    </Popover>
  );
}
