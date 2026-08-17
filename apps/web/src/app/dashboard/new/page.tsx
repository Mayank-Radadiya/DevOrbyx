import type { Metadata } from "next";
import { Building2 } from "lucide-react";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { CreateOrgForm } from "@/components/orgs/create-org-form";

export const metadata: Metadata = {
  title: "Create Organization | DevOrbit",
  description: "Create a new organization workspace for your engineering team on DevOrbit.",
};

export default function NewOrganizationPage() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 py-12">
      <Card className="w-full max-w-lg border-border/80 shadow-xl backdrop-blur-sm">
        <CardHeader className="space-y-2 text-center pb-6">
          <div className="mx-auto mb-1 flex size-12 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Building2 className="size-6" />
          </div>
          <CardTitle className="text-2xl font-bold tracking-tight">
            Create your organization
          </CardTitle>
          <CardDescription className="text-muted-foreground text-sm max-w-sm mx-auto">
            Set up an organization workspace to manage autonomous developer agents, repositories,
            and team members.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <CreateOrgForm />
        </CardContent>
      </Card>
    </div>
  );
}
