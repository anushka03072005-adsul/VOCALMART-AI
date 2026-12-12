"use client";

import { useRef, useState } from "react";

import { Field, FormError } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { api, errorMessage } from "@/lib/api";
import type { Address } from "@/lib/types";

const FIELDS: { name: keyof Address; label: string; autoComplete: string; required?: boolean; type?: string }[] = [
  { name: "label", label: "Address name (for example Home or Work)", autoComplete: "off", required: true },
  { name: "full_name", label: "Full name", autoComplete: "name", required: true },
  { name: "phone", label: "Phone number", autoComplete: "tel", required: true, type: "tel" },
  { name: "address_line1", label: "Address line 1", autoComplete: "address-line1", required: true },
  { name: "address_line2", label: "Address line 2 (optional)", autoComplete: "address-line2" },
  { name: "city", label: "City", autoComplete: "address-level2", required: true },
  { name: "state", label: "State", autoComplete: "address-level1", required: true },
  { name: "postal_code", label: "PIN code", autoComplete: "postal-code", required: true },
];

export function AddressForm({ onSaved, onCancel }: { onSaved: (a: Address) => void; onCancel?: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const errorRef = useRef<HTMLDivElement>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget));
    const missing = FIELDS.filter((f) => f.required && !String(data[f.name] ?? "").trim()).map((f) => f.label);
    if (missing.length) {
      setError(`Please fill in: ${missing.join(", ")}.`);
      requestAnimationFrame(() => errorRef.current?.focus());
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const address = await api<Address>("/users/me/addresses", {
        body: {
          ...data,
          address_line2: data.address_line2 || null,
          is_default: data.is_default === "on",
        },
      });
      onSaved(address);
    } catch (err) {
      setError(errorMessage(err));
      requestAnimationFrame(() => errorRef.current?.focus());
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4" aria-label="New address">
      <FormError ref={errorRef} message={error} />
      <div className="grid gap-4 sm:grid-cols-2">
        {FIELDS.map((f) => (
          <Field key={f.name} name={f.name} label={f.label} autoComplete={f.autoComplete}
            required={f.required} type={f.type ?? "text"} />
        ))}
      </div>
      <div className="flex items-center gap-2">
        <input id="addr-default" name="is_default" type="checkbox" className="size-5" />
        <label htmlFor="addr-default">Make this my default address</label>
      </div>
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save address"}</Button>
        {onCancel && <Button type="button" variant="outline" onClick={onCancel}>Cancel</Button>}
      </div>
    </form>
  );
}

export function formatAddress(a: Omit<Address, "id" | "is_default" | "created_at">) {
  return [a.full_name, a.address_line1, a.address_line2, `${a.city}, ${a.state} ${a.postal_code}`, a.country, a.phone]
    .filter(Boolean)
    .join(", ");
}
