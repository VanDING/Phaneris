import { useRender } from "@base-ui/react/use-render"
import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"

const badgeVariants = cva(
  "inline-flex items-center rounded-md border px-2.5 py-0.5 text-meta font-medium",
  {
    variants: {
      variant: {
        default:
          "border-transparent bg-foreground text-background",
        secondary:
          "border-transparent bg-foreground/5 text-foreground hover:bg-foreground/10",
        destructive:
          "border-transparent bg-destructive text-destructive-foreground",
        outline: "text-foreground",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {
  render?: useRender.ComponentProps<"div">["render"]
}

function Badge({ className, variant, render, ...props }: BadgeProps) {
  return useRender({
    defaultTagName: "div",
    render,
    props: { "data-slot": "badge", className: cn(badgeVariants({ variant }), className), ...props },
  })
}

export { Badge, badgeVariants }
