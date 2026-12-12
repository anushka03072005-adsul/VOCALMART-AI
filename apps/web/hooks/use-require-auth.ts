"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";

import { useAuth } from "@/components/providers/auth";

/** Redirects to sign-in (and back afterwards) when there is no session. */
export function useRequireAuth(role?: "ADMIN") {
  const { user, loading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (loading) return;
    if (!user) router.replace(`/login?next=${encodeURIComponent(pathname)}`);
    else if (role && user.role !== role) router.replace("/");
  }, [user, loading, role, router, pathname]);

  return { user, ready: !loading && !!user && (!role || user.role === role) };
}
