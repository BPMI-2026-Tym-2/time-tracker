'use client';

import { useEffect, useState } from 'react';
import { Clock3, Play, Square } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { toast } from '@/components/ui/toast';
import { authClient } from '@/lib/auth-client';
import { cn } from '@/lib/utils';
import { AddActivityDialog } from './add-activity-dialog';
import {
  MAX_TIMER_DURATION_MS,
  clearStoredTimer,
  evaluateTimer,
  formatTimerDuration,
  parseStoredTimer,
  readStoredTimer,
  timerStorageKey,
  writeStoredTimer,
  type StoredActivityTimer,
} from './activity-timer-storage';

const dateTimeFormatter = new Intl.DateTimeFormat('cs-CZ', {
  dateStyle: 'medium',
  timeStyle: 'short',
});

type PendingDraft = {
  startedAt: Date;
  endedAt: Date;
  fromCap: boolean;
};

export function ActivityTimer() {
  const { data: session } = authClient.useSession();
  const userId = session?.user.id;

  if (!userId) return null;
  return <UserActivityTimer key={userId} userId={userId} />;
}

function UserActivityTimer({ userId }: { userId: string }) {
  const [timer, setTimer] = useState<StoredActivityTimer | null>(null);
  const [nowMs, setNowMs] = useState<number>(0);
  const [cappedPromptOpen, setCappedPromptOpen] = useState(false);
  const [draft, setDraft] = useState<PendingDraft>();

  // Hydrate timer from localStorage only after mount to avoid SSR hydration mismatches.
  useEffect(() => {
    const hydrate = (stored: StoredActivityTimer | null) => {
      const current = Date.now();
      setNowMs(current);
      if (!stored) {
        setTimer(null);
        setCappedPromptOpen(false);
        return;
      }

      const evaluated = evaluateTimer(stored, current);
      if (evaluated.isCapped) {
        const capped: StoredActivityTimer = stored.cappedAt
          ? stored
          : { ...stored, cappedAt: evaluated.endedAt.toISOString() };
        if (!stored.cappedAt) {
          writeStoredTimer(userId, capped);
        }
        setTimer(capped);
        setCappedPromptOpen(true);
      } else {
        setTimer(stored);
      }
    };

    const timerId = window.setTimeout(() => {
      hydrate(readStoredTimer(userId));
    }, 0);

    const key = timerStorageKey(userId);
    const onStorage = (event: StorageEvent) => {
      if (event.key !== key) return;
      hydrate(parseStoredTimer(event.newValue));
    };

    window.addEventListener('storage', onStorage);
    return () => {
      window.clearTimeout(timerId);
      window.removeEventListener('storage', onStorage);
    };
  }, [userId]);

  const isRunning = Boolean(timer && !timer.cappedAt);

  useEffect(() => {
    if (!timer || timer.cappedAt) return;

    const tick = () => {
      const current = Date.now();
      setNowMs(current);
      const evaluated = evaluateTimer(timer, current);
      if (evaluated.isCapped) {
        const capped: StoredActivityTimer = {
          ...timer,
          cappedAt: evaluated.endedAt.toISOString(),
        };
        writeStoredTimer(userId, capped);
        setTimer(capped);
        setCappedPromptOpen(true);
      }
    };

    const intervalId = window.setInterval(tick, 1000);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') tick();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [timer, userId]);

  const evaluated = timer ? evaluateTimer(timer, nowMs) : null;
  const elapsedMs = evaluated ? evaluated.elapsedMs : 0;
  const formattedTime = formatTimerDuration(elapsedMs);
  const isCapped = Boolean(evaluated?.isCapped);

  function resetTimer() {
    clearStoredTimer(userId);
    setTimer(null);
    setCappedPromptOpen(false);
    setDraft(undefined);
  }

  function handleToggle() {
    if (draft) return;

    const current = Date.now();
    if (!timer) {
      const started: StoredActivityTimer = {
        version: 1,
        startedAt: new Date(current).toISOString(),
      };
      writeStoredTimer(userId, started);
      setNowMs(current);
      setTimer(started);
      setCappedPromptOpen(false);
      return;
    }

    const state = evaluateTimer(timer, current);
    if (state.isCapped) {
      const capped: StoredActivityTimer = timer.cappedAt
        ? timer
        : { ...timer, cappedAt: state.endedAt.toISOString() };
      writeStoredTimer(userId, capped);
      setTimer(capped);
      setCappedPromptOpen(true);
      return;
    }

    const safeEndedAt = new Date(
      Math.min(
        state.startedAt.getTime() + MAX_TIMER_DURATION_MS,
        Math.max(current, state.startedAt.getTime() + 1000),
      ),
    );
    clearStoredTimer(userId);
    setTimer(null);
    setDraft({ startedAt: state.startedAt, endedAt: safeEndedAt, fromCap: false });
  }

  function handleSaveCapped() {
    if (!evaluated) return;
    setCappedPromptOpen(false);
    setDraft({
      startedAt: evaluated.startedAt,
      endedAt: evaluated.endedAt,
      fromCap: true,
    });
  }

  function handleDialogClose() {
    if (draft?.fromCap) {
      setDraft(undefined);
      setCappedPromptOpen(true);
      return;
    }
    resetTimer();
  }

  return (
    <>
      <div role="group" aria-label="Časomíra aktivity" className="flex items-center gap-1.5">
        <div className="relative flex items-center">
          {isRunning ? (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute left-2 size-2 rounded-full bg-[#163820] motion-safe:animate-pulse"
            />
          ) : null}
          <Input
            type="text"
            readOnly
            value={formattedTime}
            aria-label="Uběhlý čas časomíry"
            aria-live="off"
            className={cn(
              'h-9 w-22 rounded-xl border-[#82796a]/60 bg-[#f9f7f1] text-center font-mono text-xs font-semibold text-[#211e18] tabular-nums shadow-none sm:w-25 sm:text-sm',
              isRunning && 'border-[#163820]/50 bg-[#ecdec8] pl-5',
              isCapped && 'border-amber-600/60 bg-amber-50 text-amber-950',
            )}
          />
        </div>
        <Button
          type="button"
          variant="outline"
          size="icon"
          disabled={Boolean(draft)}
          aria-label={
            isCapped
              ? 'Časomíra dosáhla 24 hodin, otevřít volbu uložení'
              : isRunning
                ? 'Zastavit měření času'
                : 'Spustit měření času'
          }
          title={
            isCapped
              ? 'Časomíra dosáhla 24 hodin'
              : isRunning
                ? 'Zastavit měření času'
                : 'Spustit měření času'
          }
          onClick={handleToggle}
          className={cn(
            'size-9 rounded-xl border-[#82796a] bg-[#ecdec8] text-[#211e18] hover:bg-[#e1d0b2]',
            isRunning && 'bg-[#b19a72] hover:bg-[#a68e63]',
            isCapped && 'border-amber-600 bg-amber-100 text-amber-950 hover:bg-amber-200',
          )}
        >
          {timer ? (
            <Square aria-hidden="true" className="size-4" fill="currentColor" />
          ) : (
            <Play aria-hidden="true" className="size-4" fill="currentColor" />
          )}
        </Button>
      </div>

      {cappedPromptOpen && evaluated ? (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setCappedPromptOpen(false);
          }}
        >
          <DialogContent
            showCloseButton={false}
            className="gap-5 overscroll-contain rounded-2xl p-6 sm:max-w-110"
          >
            <DialogHeader className="gap-2">
              <DialogTitle className="flex items-center gap-2 text-lg font-semibold">
                <Clock3 aria-hidden="true" className="size-5 shrink-0 text-amber-700" />
                Časomíra dosáhla limitu 24 hodin
              </DialogTitle>
              <DialogDescription>
                Běžící časomíra dosáhla maximální délky 24 hodin (od{' '}
                {dateTimeFormatter.format(evaluated.startedAt)} do{' '}
                {dateTimeFormatter.format(evaluated.endedAt)}). Chcete tuto aktivitu uložit do
                osobního záznamníku, nebo ji zahodit?
              </DialogDescription>
            </DialogHeader>
            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" variant="outline" onClick={resetTimer}>
                Zahodit
              </Button>
              <Button type="button" onClick={handleSaveCapped}>
                Uložit aktivitu
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      ) : null}

      {draft ? (
        <AddActivityDialog
          startedAt={draft.startedAt}
          endedAt={draft.endedAt}
          userId={userId}
          onClose={handleDialogClose}
          onSaved={() => {
            resetTimer();
            toast.add({
              type: 'success',
              title: 'Aktivita byla uložena do osobního záznamníku.',
            });
          }}
        />
      ) : null}
    </>
  );
}
