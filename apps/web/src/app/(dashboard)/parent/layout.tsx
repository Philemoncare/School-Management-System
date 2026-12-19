"use client";

import React from "react";
import Link from "next/link";
import { Lock } from "lucide-react";
import { useAuth } from "@/context/auth-context";
import { collectUserRoles } from "@/lib/auth/roles";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadingSpinner } from "@/components/ui/loading-state";
import { buttonVariants } from "@/components/ui/button";

export default function ParentPortalLayout({ children }: { children: React.ReactNode }) {
  const { user, loading, activeSchoolId } = useAuth();

  if (loading) {
    return <LoadingSpinner label="Checking portal access…" />;
  }

  const roles = collectUserRoles(user, activeSchoolId);
  if (!roles.includes("PARENT") && !roles.includes("GUARDIAN")) {
    return (
      <div className="surface-panel mx-auto max-w-xl">
        <EmptyState
          title="Parent portal access only"
          description="These pages belong to the guardian portal and are available to parents with a linked student. Staff should use the main workspace instead."
          icon={<Lock className="h-6 w-6" aria-hidden="true" />}
          actionButton={
            <Link href="/dashboard" className={buttonVariants({ size: "sm" })}>
              Back to Dashboard
            </Link>
          }
        />
      </div>
    );
  }

  return <>{children}</>;
}
