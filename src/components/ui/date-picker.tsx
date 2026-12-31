import * as React from "react";
import { format } from "date-fns";
import { Calendar as CalendarIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { useSettings } from "@/contexts/SettingsContext";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

interface DatePickerProps {
  date?: Date;
  onDateChange?: (date: Date | undefined) => void;
  placeholder?: string;
  className?: string;
  /** yyyy-MM-dd: this day and every earlier one are greyed out (e.g. the paper-registers cut-over). */
  disabledThrough?: string | null;
  /** yyyy-MM-dd: every later day is greyed out (today, for a record of something that has happened). */
  disabledAfter?: string | null;
}

export function DatePicker({ date, onDateChange, placeholder = "Pick a date", className, disabledThrough, disabledAfter }: DatePickerProps) {
  const [open, setOpen] = React.useState(false);
  const { settings } = useSettings();
  const firstOpenDay = React.useMemo(() => {
    if (!disabledThrough) return undefined;
    const [y, m, d] = disabledThrough.slice(0, 10).split("-").map(Number);
    return new Date(y, m - 1, d + 1);
  }, [disabledThrough]);
  const lastOpenDay = React.useMemo(() => {
    if (!disabledAfter) return undefined;
    const [y, m, d] = disabledAfter.slice(0, 10).split("-").map(Number);
    return new Date(y, m - 1, d);
  }, [disabledAfter]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          className={cn(
            // A field, drawn like the other fields rather than like a button.
            "w-full justify-start border-input bg-field px-2.5 text-left font-normal hover:bg-field hover:text-foreground",
            !date && "text-muted-foreground",
            className,
          )}
        >
          <CalendarIcon className="mr-2 h-4 w-4" />
          {date ? <span className="figure">{format(date, settings.dateFormat || "dd/MM/yyyy")}</span> : placeholder}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0">
        <Calendar
          mode="single"
          selected={date}
          onSelect={(d) => { onDateChange?.(d); setOpen(false); }}
          defaultMonth={date ?? new Date()}
          disabled={[...(firstOpenDay ? [{ before: firstOpenDay }] : []), ...(lastOpenDay ? [{ after: lastOpenDay }] : [])]}
          initialFocus
        />
      </PopoverContent>
    </Popover>
  );
}
