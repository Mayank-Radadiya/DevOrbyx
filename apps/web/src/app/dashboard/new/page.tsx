import type { Metadata } from "next";
import { SetupFrame } from "@/components/onboarding/setup-frame";
import { NewOrgCard } from "./new-org-card";

export const metadata: Metadata = {
  title: "Create Organization",
  description: "Create a new organization workspace for your engineering team on DevOrbyx.",
};

/** Opens the standalone organization creation form. */
export default function NewOrganizationPage() {
  return (
    <SetupFrame backLabel="Back to site">
      <NewOrgCard />
    </SetupFrame>
  );
}
