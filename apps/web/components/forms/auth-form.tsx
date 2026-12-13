"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useRef, useState } from "react";

import { Field, FormError } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { useAnnouncer } from "@/components/providers/announcer";
import { useAuth } from "@/components/providers/auth";
import { errorMessage } from "@/lib/api";

export function AuthForm({ mode }: { mode: "login" | "register" }) {
  const { login, register } = useAuth();
  const { announce } = useAnnouncer();
  const router = useRouter();
  const next = useSearchParams().get("next");
  const errorRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const email = String(data.get("email") ?? "").trim();
    const password = String(data.get("password") ?? "");
    const fullName = String(data.get("full_name") ?? "").trim();

    const errs: Record<string, string> = {};
    if (mode === "register" && !fullName) errs.full_name = "Enter your full name.";
    if (!email) errs.email = "Enter your email address.";
    if (mode === "register" && password.length < 8) errs.password = "Password must be at least 8 characters.";
    if (mode === "login" && !password) errs.password = "Enter your password.";
    setFieldErrors(errs);
    if (Object.keys(errs).length) {
      setError(`There ${Object.keys(errs).length === 1 ? "is 1 problem" : `are ${Object.keys(errs).length} problems`} with the form.`);
      requestAnimationFrame(() => errorRef.current?.focus());
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const user = mode === "login" ? await login(email, password) : await register(fullName, email, password);
      announce(mode === "login" ? `Welcome back, ${user.full_name}.` : `Account created. Welcome, ${user.full_name}.`);
      // Only follow same-site relative paths.
      router.push(next && next.startsWith("/") && !next.startsWith("//") ? next : "/");
    } catch (err) {
      setError(errorMessage(err));
      requestAnimationFrame(() => errorRef.current?.focus());
    } finally {
      setBusy(false);
    }
  }

  const isLogin = mode === "login";
  return (
    <div className="sticker mx-auto max-w-md space-y-6 p-6 sm:p-8">
      <h1 className="text-4xl font-extrabold">{isLogin ? "Sign in" : "Create an account"}</h1>
      <FormError ref={errorRef} message={error} />
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        {!isLogin && (
          <Field label="Full name" name="full_name" autoComplete="name" required error={fieldErrors.full_name} />
        )}
        <Field label="Email address" name="email" type="email" autoComplete="email" required error={fieldErrors.email} />
        <Field
          label="Password"
          name="password"
          type="password"
          autoComplete={isLogin ? "current-password" : "new-password"}
          hint={isLogin ? undefined : "At least 8 characters."}
          required
          error={fieldErrors.password}
        />
        <Button type="submit" size="lg" className="w-full" disabled={busy}>
          {busy ? "Please wait…" : isLogin ? "Sign in" : "Create account"}
        </Button>
      </form>
      <p>
        {isLogin ? "New to VocaMart? " : "Already have an account? "}
        <Link href={isLogin ? "/register" : "/login"} className="underline underline-offset-4 font-medium">
          {isLogin ? "Create an account" : "Sign in"}
        </Link>
      </p>
    </div>
  );
}
