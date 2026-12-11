import { useSettings } from "@/contexts/SettingsContext";
import { cn } from "@/lib/utils";

/**
 * "Amounts in PKR" for a page or section head, so the figures under it are shown without the
 * currency: small label text in the page's colour, set inline after a description ("… · Amounts in PKR").
 * `currency` overrides the saved setting (e.g. one being edited on the Settings page).
 */
export default function AmountsNote({ currency, className }: { currency?: string; className?: string }) {
  const { settings } = useSettings();
  return (
    <span
      className={cn(
        "inline-flex w-fit items-center whitespace-nowrap text-[11px] font-semibold leading-[15px] tracking-[0.2px] text-tone",
        className,
      )}
    >
      Amounts in {currency || settings.currency}
    </span>
  );
}
