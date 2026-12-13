"use client";

import { useEffect, useState } from "react";

import { PreferencesForm } from "@/components/a11y/preferences-form";
import { AddressForm, formatAddress } from "@/components/forms/address-form";
import { Button } from "@/components/ui/button";
import { useAnnouncer } from "@/components/providers/announcer";
import { useRequireAuth } from "@/hooks/use-require-auth";
import { api, errorMessage } from "@/lib/api";
import type { Address } from "@/lib/types";

export default function AccountPage() {
  const { user, ready } = useRequireAuth();
  const { announce } = useAnnouncer();
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    if (ready) api<Address[]>("/users/me/addresses").then(setAddresses);
  }, [ready]);

  if (!ready || !user) return <p role="status">Loading your account…</p>;

  async function remove(a: Address) {
    if (!window.confirm(`Delete the address “${a.label}”?`)) return;
    try {
      await api(`/users/me/addresses/${a.id}`, { method: "DELETE" });
      setAddresses(await api<Address[]>("/users/me/addresses"));
      announce(`Address ${a.label} deleted.`);
    } catch (e) {
      announce(errorMessage(e), { politeness: "assertive" });
    }
  }

  async function makeDefault(a: Address) {
    await api(`/users/me/addresses/${a.id}`, { method: "PATCH", body: { is_default: true } });
    setAddresses(await api<Address[]>("/users/me/addresses"));
    announce(`${a.label} is now your default address.`);
  }

  return (
    <div className="space-y-10 max-w-3xl">
      <div>
        <h1 className="text-4xl font-extrabold">Your account</h1>
        <p className="text-muted-foreground">{user.full_name} · {user.email}</p>
      </div>

      <section aria-labelledby="addresses-heading" className="space-y-4">
        <h2 id="addresses-heading" className="text-2xl font-extrabold">Saved addresses</h2>
        {addresses.length === 0 && <p>No saved addresses yet.</p>}
        <ul className="space-y-2">
          {addresses.map((a) => (
            <li key={a.id} className="rounded-lg border border-input shadow-sm bg-card p-4 flex flex-wrap items-center gap-3">
              <div className="flex-1 min-w-60">
                <p className="font-medium">{a.label}{a.is_default ? " (default)" : ""}</p>
                <p className="text-muted-foreground">{formatAddress(a)}</p>
              </div>
              {!a.is_default && (
                <Button variant="outline" size="sm" onClick={() => makeDefault(a)}>
                  Make default<span className="sr-only">: {a.label}</span>
                </Button>
              )}
              <Button variant="ghost" size="sm" onClick={() => remove(a)}>
                Delete<span className="sr-only"> {a.label}</span>
              </Button>
            </li>
          ))}
        </ul>
        {adding ? (
          <AddressForm
            onSaved={async (a) => {
              setAddresses(await api<Address[]>("/users/me/addresses"));
              setAdding(false);
              announce(`Address ${a.label} saved.`);
            }}
            onCancel={() => setAdding(false)}
          />
        ) : (
          <Button variant="outline" onClick={() => setAdding(true)}>Add an address</Button>
        )}
      </section>

      <section aria-label="Preferences">
        <PreferencesForm />
      </section>
    </div>
  );
}
