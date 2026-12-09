import { DatePicker } from "@/components/ui/date-picker";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { PRESETS, periodText, type PeriodPreset } from "@/lib/reportPeriods";
import type { ReportPeriod } from "@/utils/accounting";

interface PeriodPickerProps {
  /** The trigger's id, for the caller's <label htmlFor>. */
  id: string;
  preset: PeriodPreset;
  onPresetChange: (preset: PeriodPreset) => void;
  customFrom?: Date;
  customTo?: Date;
  onCustomFromChange: (d: Date | undefined) => void;
  onCustomToChange: (d: Date | undefined) => void;
  /** The period the choice resolves to (lib/reportPeriods.ts), shown after the preset's name. */
  period: ReportPeriod;
  /** Formats a yyyy-MM-dd day in the date format from Settings. */
  fmt: (key: string) => string;
  triggerClassName?: string;
}

/**
 * The report period: a preset ("Open years (01/01/2026 – 08/12/2026)") and, for a custom period,
 * From and To dates. The caller lays it out and labels it; From and To wrap together.
 */
export default function PeriodPicker({ id, preset, onPresetChange, customFrom, customTo, onCustomFromChange, onCustomToChange, period, fmt, triggerClassName }: PeriodPickerProps) {
  const invalid = !!period.from && period.from > period.to;
  const range = preset === "all" ? `to ${fmt(period.to)}` : periodText(period, fmt);
  const label = PRESETS.find((p) => p.value === preset)?.label ?? "";
  return (
    <>
      <Select value={preset} onValueChange={(v) => onPresetChange(v as PeriodPreset)}>
        <SelectTrigger id={id} className={cn("w-auto min-w-[17rem] gap-3", triggerClassName)}>
          <SelectValue>
            {label} <span className={cn("figure", invalid ? "text-destructive" : "text-muted-foreground")}>({range})</span>
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          {PRESETS.map((p) => (
            <SelectItem key={p.value} value={p.value}>
              {p.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {preset === "custom" && (
        <div className="flex flex-wrap items-center gap-2">
          <DatePicker date={customFrom} onDateChange={onCustomFromChange} placeholder="From (inception)" className="w-auto min-w-[10.5rem]" />
          <DatePicker date={customTo} onDateChange={onCustomToChange} placeholder="To (today)" className="w-auto min-w-[10.5rem]" />
        </div>
      )}
    </>
  );
}
