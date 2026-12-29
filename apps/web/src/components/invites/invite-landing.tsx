import Link from "next/link";
import Image from "next/image";
import { AlertTriangle, Building2, LogIn, RefreshCw, XCircle } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { InviteAcceptanceView } from "@/components/invites/invite-acceptance-view";

import { SetupFrame } from "@/components/onboarding/setup-frame";

type Invite = { email: string; role: string; orgName: string; orgSlug: string };

interface InviteLandingProps {
  invite: Invite | null;
  currentUser?: { email?: string | null };
  token: string;
  initialAccepted?: boolean;
}

/** Renders the recoverable invite states using only fields selected by the route. */
export function InviteLanding({
  invite: inviteWithOrg,
  currentUser,
  token,
  initialAccepted,
}: InviteLandingProps) {
  const isExpired = inviteWithOrg === null;

  return (
    <SetupFrame>
      <Card variant="outline" className="min-w-0 bg-panel">
        {/* Invitation identity */}
        <div className="px-6 pt-6">
          <div className="flex size-10 items-center justify-center rounded-lg border border-hairline bg-surface">
            {isExpired ? (
              <XCircle aria-hidden="true" className="size-5 text-danger" />
            ) : (
              <Image
                src="/icons/logo.svg"
                alt="DevOrbyx Logo"
                width={41}
                height={40}
                priority
                className="h-auto w-5"
              />
            )}
          </div>
        </div>

        {/* State 1: Invalid or Expired */}
        {isExpired ? (
          <>
            <CardHeader className="pb-2">
              <h1 className="text-title font-medium tracking-tight text-text wrap-anywhere">
                Invalid or Expired Invitation
              </h1>
              <CardDescription className="mt-2 text-sm text-text-muted">
                This invitation link is invalid, has already been accepted, or has expired.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 pt-4">
              <Alert variant="destructive">
                <AlertTriangle className="size-4" />
                <AlertTitle>Invitation Not Found</AlertTitle>
                <AlertDescription>
                  Please contact your organization administrator to request a new invitation.
                </AlertDescription>
              </Alert>
              <Button render={<Link href="/" />} className="min-h-(--target) w-full">
                Return to Home
              </Button>
            </CardContent>
          </>
        ) : !currentUser ? (
          /* State 2: Logged Out */
          <>
            <CardHeader className="pb-2">
              <h1 className="text-title font-medium tracking-tight text-text wrap-anywhere">
                Team Invitation
              </h1>
              <CardDescription className="mt-2 text-sm text-text-muted">
                You have been invited to join{" "}
                <span
                  className="block min-w-0 truncate font-medium text-text"
                  title={inviteWithOrg.orgName}
                >
                  {inviteWithOrg.orgName}
                </span>{" "}
                as a{" "}
                <Badge variant="outline" className="capitalize font-mono mx-1">
                  {inviteWithOrg.role}
                </Badge>
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6 pt-4">
              <div className="rounded-xl border border-hairline bg-surface p-4 text-caption text-text-muted space-y-1 wrap-anywhere">
                <div className="text-text-muted font-mono">Invitation sent to:</div>
                <div className="font-medium text-text font-mono">{inviteWithOrg.email}</div>
              </div>

              <div className="space-y-3">
                <Button
                  render={
                    <Link
                      href={`/sign-in?callbackUrl=${encodeURIComponent(`/invites/${token}`)}`}
                    />
                  }
                  className="min-h-(--target) w-full"
                >
                  <LogIn className="size-4 mr-2" />
                  <span>Log in or Create an account</span>
                </Button>
                <p className="text-caption text-text-muted">
                  Please ensure you sign in with the email address listed above.
                </p>
              </div>
            </CardContent>
          </>
        ) : currentUser.email?.toLowerCase().trim() !== inviteWithOrg.email.toLowerCase().trim() ? (
          /* State 3: Logged In but Email Mismatch (Security Defense) */
          <>
            <CardHeader className="pb-2">
              <h1 className="text-title font-medium tracking-tight text-text wrap-anywhere">
                Account Mismatch
              </h1>
              <CardDescription className="mt-2 text-sm text-text-muted">
                You cannot accept this invitation with your current account.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6 pt-4">
              <Alert variant="warning">
                <AlertTriangle className="size-4" />
                <AlertTitle>Email Address Mismatch</AlertTitle>
                <AlertDescription className="mt-1 min-w-0 space-y-2 wrap-anywhere">
                  <p>
                    This invitation was sent to{" "}
                    <strong className="font-mono font-medium text-text">
                      {inviteWithOrg.email}
                    </strong>
                    , but you are currently signed in as{" "}
                    <strong className="font-mono font-medium text-text">{currentUser.email}</strong>
                    .
                  </p>
                  <p className="opacity-90">Please switch accounts to accept this invitation.</p>
                </AlertDescription>
              </Alert>

              <div className="space-y-3">
                <Button
                  render={
                    <Link
                      href={`/sign-in?callbackUrl=${encodeURIComponent(`/invites/${token}`)}`}
                    />
                  }
                  variant="outline"
                  className="min-h-(--target) w-full"
                >
                  <RefreshCw className="size-4 mr-2" />
                  <span>Switch Account</span>
                </Button>
              </div>
            </CardContent>
          </>
        ) : (
          /* State 4: Logged In and Ready to Accept */
          <>
            <CardHeader className="pb-2">
              <div className="flex items-center gap-2 text-caption font-medium text-text-muted">
                <Building2 className="size-3.5" />
                <span>Workspace Invitation</span>
              </div>
              <h1
                className="min-w-0 truncate text-title font-medium tracking-tight text-text"
                title={inviteWithOrg.orgName}
              >
                {inviteWithOrg.orgName}
              </h1>
              <CardDescription className="mt-2 text-sm text-text-muted">
                You have been invited to join this organization on DevOrbyx.
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-4">
              <InviteAcceptanceView
                token={token}
                initialAccepted={initialAccepted}
                orgName={inviteWithOrg.orgName}
                orgSlug={inviteWithOrg.orgSlug}
                role={inviteWithOrg.role}
                userEmail={currentUser.email || inviteWithOrg.email}
              />
            </CardContent>
          </>
        )}
      </Card>
    </SetupFrame>
  );
}
