import { useId, useRef, useState, type FormEvent, type RefObject } from 'react';
import { X } from 'lucide-react';
import { activityCalendarDate, pastActivityDateMessage } from '@time-tracker/shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTitle } from '@/components/ui/popover';
import { Textarea } from '@/components/ui/textarea';
import {
  calendarLocalTime,
  calendarTimeLabel,
  minutesPerDay,
  parseCalendarTimeRange,
} from './activity-calendar-selection';
import { useActivitySubmission } from './use-activity-submission';

type QuickActivityPopoverProps = {
  userId: string;
  organizationId?: string;
  selection: { day: Date; start: number; end: number };
  anchor: RefObject<HTMLLIElement | null>;
  returnFocus: RefObject<HTMLDivElement | null>;
  onClose: () => void;
  onTimeChange: (range: { start: number; end: number }) => void;
};

export function QuickActivityPopover({
  userId,
  organizationId,
  selection,
  anchor,
  returnFocus,
  onClose,
  onTimeChange,
}: QuickActivityPopoverProps) {
  const id = useId();
  const nameInput = useRef<HTMLInputElement>(null);
  const startInput = useRef<HTMLInputElement>(null);
  const [startTime, setStartTime] = useState(() => calendarTimeLabel(selection.start));
  const [endTime, setEndTime] = useState(() => calendarTimeLabel(selection.end % minutesPerDay));
  const [missingName, setMissingName] = useState(false);
  const { busy, error, setError, overlappingActivity, dismissOverlap, submit, confirmOverlap } =
    useActivitySubmission(userId, organizationId, onClose);
  const fieldsDisabled = busy || Boolean(overlappingActivity);

  function close() {
    onClose();
    returnFocus.current?.focus({ preventScroll: true });
  }

  function updateTime(start: string, end: string) {
    setStartTime(start);
    setEndTime(end);
    const range = parseCalendarTimeRange(start, end);
    if (
      range &&
      calendarLocalTime(selection.day, range.start) &&
      calendarLocalTime(selection.day, range.end)
    ) {
      setError(undefined);
      onTimeChange(range);
    }
  }

  function editTime() {
    dismissOverlap();
    requestAnimationFrame(() => startInput.current?.focus());
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (fieldsDisabled) return;

    const fields = new FormData(event.currentTarget);
    const name = String(fields.get('name') ?? '').trim();
    const description = String(fields.get('description') ?? '').trim() || undefined;
    setMissingName(!name);
    setError(undefined);
    if (!name) return;

    const range = parseCalendarTimeRange(startTime, endTime);
    if (!range) {
      setError('Zadejte čas od a do. Konec musí být po začátku.');
      return;
    }

    const startedAt = calendarLocalTime(selection.day, range.start);
    const endedAt = calendarLocalTime(selection.day, range.end);
    if (!startedAt || !endedAt) {
      setError('Vyberte platný začátek a konec aktivity.');
      return;
    }
    if (activityCalendarDate(startedAt) < activityCalendarDate()) {
      setError(pastActivityDateMessage);
      return;
    }

    await submit({
      name,
      description,
      startedAt: startedAt.toISOString(),
      endedAt: endedAt.toISOString(),
      recurrence: 'none',
    });
  }

  return (
    <Popover
      open
      onOpenChange={(open, details) => {
        if (!open && !busy && details.reason === 'escape-key') close();
      }}
    >
      <PopoverContent
        anchor={anchor}
        side="right"
        align="start"
        sideOffset={8}
        collisionAvoidance={{ side: 'flip', align: 'shift', fallbackAxisSide: 'end' }}
        initialFocus={nameInput}
        className="max-h-[calc(100dvh-1rem)] max-w-[calc(100vw-1rem)] gap-3 overflow-y-auto rounded-xl"
      >
        <div className="flex items-center justify-between gap-2">
          <PopoverTitle>Přidat aktivitu</PopoverTitle>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Zavřít"
            disabled={busy}
            onClick={close}
          >
            <X aria-hidden="true" />
          </Button>
        </div>
        <form noValidate className="grid gap-3" onSubmit={(event) => void handleSubmit(event)}>
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-name`}>
              Název aktivity{' '}
              <span aria-hidden="true" className="text-red-600">
                *
              </span>
            </Label>
            <Input
              ref={nameInput}
              id={`${id}-name`}
              name="name"
              placeholder="Zadejte název..."
              required
              maxLength={200}
              disabled={fieldsDisabled}
              aria-invalid={missingName}
              aria-describedby={missingName ? `${id}-name-error` : undefined}
            />
            {missingName && (
              <p id={`${id}-name-error`} role="alert" className="text-destructive text-xs">
                Název aktivity nesmí být prázdný.
              </p>
            )}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-description`}>Popis aktivity</Label>
            <Textarea
              id={`${id}-description`}
              name="description"
              placeholder="Zadejte popis..."
              maxLength={2000}
              disabled={fieldsDisabled}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor={`${id}-start`}>Od</Label>
              <Input
                ref={startInput}
                id={`${id}-start`}
                type="time"
                name="startedAt"
                value={startTime}
                required
                disabled={fieldsDisabled}
                onChange={(event) => updateTime(event.currentTarget.value, endTime)}
              />
            </div>
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor={`${id}-end`}>Do</Label>
              <Input
                id={`${id}-end`}
                type="time"
                name="endedAt"
                value={endTime}
                required
                disabled={fieldsDisabled}
                onChange={(event) => updateTime(startTime, event.currentTarget.value)}
              />
            </div>
          </div>
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
          {overlappingActivity && (
            <p role="status" className="rounded-xl bg-sky-50 p-2 text-sky-900">
              Zadaný čas se překrývá s existující aktivitou.
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="border-[#82796a] bg-[#ecdec8] text-[#211e18] hover:bg-[#e1d0b2]"
              disabled={busy}
              onClick={overlappingActivity ? editTime : close}
            >
              {overlappingActivity ? 'Upravit čas' : 'Zrušit'}
            </Button>
            {overlappingActivity ? (
              <Button type="button" size="sm" disabled={busy} onClick={() => void confirmOverlap()}>
                Vytvořit i přesto
              </Button>
            ) : (
              <Button type="submit" size="sm" disabled={busy}>
                {busy ? 'Zpracovávám…' : 'Vytvořit'}
              </Button>
            )}
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}
