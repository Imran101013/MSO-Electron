import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  // A press gives under the pointer (2026-12-24): a slight scale in 100ms, back as it is let go.
  "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-sm text-[13px] font-semibold leading-[18px] transition-[color,background-color,border-color,transform] duration-100 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        // MSO Ledger: flat. The one filled action is seal navy; everything else is a white
        // button with a hairline that takes the colour it sits in (the page's or the card's) on
        // hover, its icon in that colour. Destructive actions inside a page use "danger" (rose
        // outline); "destructive" (rose fill) is for the confirm in a dialog.
        default:
          "bg-primary text-primary-foreground hover:bg-primary/90",
        destructive:
          "bg-destructive text-destructive-foreground hover:bg-destructive/90",
        danger:
          "border border-destructive/50 bg-card text-destructive hover:bg-destructive-soft",
        outline:
          "border border-border bg-card text-foreground hover:border-tone-line hover:bg-tone-soft",
        secondary:
          "bg-success text-success-foreground hover:bg-success/90",
        ghost:
          "text-foreground hover:bg-muted",
        link:
          "text-primary underline-offset-4 hover:underline p-0 h-auto",
      },
      size: {
        default: "h-8 px-3.5 py-1.5",
        sm:      "h-7 px-2.5 py-1 text-xs",
        lg:      "h-10 px-5 py-2 text-sm",
        icon:    "h-8 w-8",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

// A class that gives a button its own text colour (the green of a WhatsApp action, the rose of a
// delete): its icon then keeps that colour instead of taking the page's.
const OWN_COLOUR = /(^|\s)(hover:)?text-(primary|success|destructive|warning|foreground|muted-foreground|seal|tone|white)\b/;

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    const toneIcon = (variant === "outline" || variant === "ghost") && !OWN_COLOUR.test(className ?? "");
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }), toneIcon && "[&_svg]:text-tone")}
        ref={ref}
        {...props}
      />
    );
  }
);
Button.displayName = "Button";

export { Button, buttonVariants };
