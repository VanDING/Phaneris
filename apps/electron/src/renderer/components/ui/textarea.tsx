import { Field } from '@base-ui/react/field'
import * as React from "react"

import { cn } from "@/lib/utils"

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <Field.Control render={<textarea className="craft-field-input" {...props} />}
      data-slot="textarea"
      className={cn(
        "craft-control craft-field-input flex field-sizing-content min-h-16 w-full rounded-md border shadow-xs px-3 py-2 text-body disabled:cursor-not-allowed disabled:opacity-50 md:text-body",
        className
      )}
    />
  )
}

export { Textarea }
