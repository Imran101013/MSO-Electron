import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1 whitespace-nowrap rounded-sm border border-transparent px-2 py-0.5 text-[11px] font-semibold leading-[15px] tracking-[0.2px] transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2",
  {
    variants: {
      variant: {
        // Tinted chips (MSO Ledger): the colour in force (the page's or the card's) for neutral
        // facts, green for in / paid / present, amber for pending / on leave / coming up, rose
        // for overdue / defaulted / absent.
        default: "bg-tone/10 text-tone-ink dark:bg-tone/15",
        secondary: "bg-success-soft text-success-soft-foreground",
        success: "bg-success-soft text-success-soft-foreground",
        warning: "bg-warning-soft text-warning-soft-foreground",
        destructive: "bg-destructive-soft text-destructive-soft-foreground",
        muted: "bg-muted text-muted-foreground",
        // Provisional states ("Preview, not saved"): a dashed hairline.
        outline: "border-dashed border-foreground/35 text-foreground",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

export interface BadgeProps extends React.HTMLAttributes<HTMLDivElement>, VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return <div className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };
