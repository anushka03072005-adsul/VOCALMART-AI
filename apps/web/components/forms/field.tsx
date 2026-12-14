import { useId } from "react";

import { cn } from "@/lib/utils";

interface FieldProps extends React.InputHTMLAttributes<HTMLInputElement> {
  ref?: React.Ref<HTMLInputElement>;
  label: string;
  error?: string;
  hint?: string;
}

/** Labelled input with its hint and error wired up via aria-describedby. */
export function Field({ label, error, hint, className, id, required, ...props }: FieldProps) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const hintId = hint ? `${inputId}-hint` : undefined;
  const errorId = error ? `${inputId}-error` : undefined;
  return (
    <div className={cn("space-y-1", className)}>
      <label htmlFor={inputId} className="block font-bold">
        {label}
        {required && <span aria-hidden="true" className="text-destructive"> *</span>}
      </label>
      {hint && <p id={hintId} className="text-sm text-muted-foreground">{hint}</p>}
      <input
        id={inputId}
        required={required}
        aria-invalid={error ? true : undefined}
        aria-describedby={[hintId, errorId].filter(Boolean).join(" ") || undefined}
        className="h-11 w-full rounded-lg border border-input shadow-sm bg-card px-3 text-base aria-invalid:border-destructive"
        {...props}
      />
      {error && <p id={errorId} className="text-sm text-destructive">{error}</p>}
    </div>
  );
}

/** Focusable summary shown at the top of a form after a failed submit. */
export function FormError({ message, ref }: { message: string | null; ref?: React.Ref<HTMLDivElement> }) {
  if (!message) return null;
  return (
    <div ref={ref} tabIndex={-1} role="alert" className="rounded-lg border border-destructive p-3 text-destructive">
      {message}
    </div>
  );
}
