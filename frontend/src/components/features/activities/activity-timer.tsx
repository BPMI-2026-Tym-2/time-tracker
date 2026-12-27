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
  stopTimer,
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

export function ActivityTimer() {
  const { data: session } = authClient.useSession();
  const userId = session?.user.id;

  if (!userId) return null;
  return <UserActivityTimer key={userId} userId={userId} />;
}

function UserActivityTimer({ userId }: { userId: string }) {
  const [timer, setTimer] = useState<StoredActivityTimer | null>(null);
  const [nowMs, setNowMs] = useState<number>(0);
  const [dialog, setDialog] = useState<'draft' | 'prompt' | null>(null);

  // Hydrate timer from localStorage only after mount to avoid SSR hydration mismatches.
  useEffect(() => {
    const hydrate = (stored: StoredActivityTimer | null) => {
      const current = Date.now();
      setNowMs(current);
      if (stored && !stored.stoppedAt && evaluateTimer(stored, current).isCapped) {
        stored = stopTimer(stored, current);
        writeStoredTimer(userId, stored);
      }
      setTimer(stored);
      setDialog(stored?.stoppedAt ? 'prompt' : null);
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

  const isRunning = Boolean(timer && !timer.stoppedAt);

  useEffect(() => {
    if (!timer || timer.stoppedAt) return;

    const tick = () => {
      const current = Date.now();
      setNowMs(current);
      const evaluated = evaluateTimer(timer, current);
      if (evaluated.isCapped) {
        const stopped = stopTimer(timer, current);
        writeStoredTimer(userId, stopped);
        setTimer(stopped);
        setDialog('prompt');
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
    setDialog(null);
  }

  function handleToggle() {
    if (timer?.stoppedAt) {
      setDialog('prompt');
      return;
    }

    const current = Date.now();
    if (!timer) {
      const started: StoredActivityTimer = {
        version: 1,
        startedAt: new Date(current).toISOString(),
      };
      writeStoredTimer(userId, started);
      setNowMs(current);
      setTimer(started);
      return;
    }

    const stopped = stopTimer(timer, current);
    writeStoredTimer(userId, stopped);
    setTimer(stopped);
    setDialog(evaluateTimer(stopped, current).isCapped ? 'prompt' : 'draft');
  }

  const toggleLabel = timer?.stoppedAt
    ? 'Otevřít zastavené měření'
    : isRunning
      ? 'Zastavit měření času'
      : 'Spustit měření času';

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
          disabled={dialog !== null}
          aria-label={toggleLabel}
          title={toggleLabel}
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

      {dialog === 'prompt' && evaluated ? (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setDialog(null);
          }}
        >
          <DialogContent
            showCloseButton={false}
            className="gap-5 overscroll-contain rounded-2xl p-6 sm:max-w-110"
          >
            <DialogHeader className="gap-2">
              <DialogTitle className="flex items-center gap-2 text-lg font-semibold">
                <Clock3 aria-hidden="true" className="size-5 shrink-0 text-amber-700" />
                {isCapped ? 'Časomíra dosáhla limitu 24 hodin' : 'Zastavené měření'}
              </DialogTitle>
              <DialogDescription>
                Měření trvalo {formattedTime} (od {dateTimeFormatter.format(evaluated.startedAt)} do{' '}
                {dateTimeFormatter.format(evaluated.endedAt)}). Chcete tuto aktivitu uložit do
                osobního záznamníku, nebo ji zahodit?
              </DialogDescription>
            </DialogHeader>
            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" variant="outline" onClick={resetTimer}>
                Zahodit
              </Button>
              <Button type="button" onClick={() => setDialog('draft')}>
                Uložit aktivitu
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      ) : null}

      {dialog === 'draft' && evaluated ? (
        <AddActivityDialog
          startedAt={evaluated.startedAt}
          endedAt={evaluated.endedAt}
          userId={userId}
          onClose={() => setDialog('prompt')}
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
