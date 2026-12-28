"use client";

import { AdminPageHeading } from "@/components/admin/admin-page-heading";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

/** Offers a retry when an admin page fails to render. */
export default function AdminError({ retry }: { retry: () => void }) {
  return (
    <div className="space-y-6">
      <AdminPageHeading title="Admin console unavailable" />
      <Alert variant="destructive">
        <AlertDescription>DevOrbyx couldn’t load this admin page. Try again.</AlertDescription>
      </Alert>
      <Button variant="outline" onClick={retry}>
        Try again
      </Button>
    </div>
  );
}
