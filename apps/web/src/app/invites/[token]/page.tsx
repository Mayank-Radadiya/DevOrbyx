import Link from "next/link";
import Image from "next/image";
import { eq } from "drizzle-orm";
import { AlertTriangle, ArrowLeft, Building2, LogIn, RefreshCw, XCircle } from "lucide-react";
import { db, orgInvites, orgs } from "@/db";
import { getServerSession } from "@/lib/auth";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { InfiniteGrid } from "@/components/motion/infinite-grid-integration";
import { ThemeToggle } from "@/components/motion/theme-toggle";
import { InviteAcceptanceView } from "@/components/invites/invite-acceptance-view";

export const dynamic = "force-dynamic";

interface InvitePageProps {
  params: Promise<{ token: string }> | { token: string };
}

export default async function InviteAcceptancePage(props: InvitePageProps) {
  const resolvedParams = await Promise.resolve(props.params);
  const token = resolvedParams?.token || "";

  // 1. Query invitation and associated organization
  const [inviteWithOrg] = await db
    .select({
      id: orgInvites.id,
      orgId: orgInvites.orgId,
      email: orgInvites.email,
      role: orgInvites.role,
      token: orgInvites.token,
      expiresAt: orgInvites.expiresAt,
      orgName: orgs.name,
      orgSlug: orgs.slug,
    })
    .from(orgInvites)
    .innerJoin(orgs, eq(orgInvites.orgId, orgs.id))
    .where(eq(orgInvites.token, token))
    .limit(1);

  const isExpired = !inviteWithOrg || new Date(inviteWithOrg.expiresAt).getTime() < Date.now();

  // 2. Fetch authenticated session
  const session = await getServerSession();
  const currentUser = session?.user;

  return (
    <div className="relative flex min-h-screen w-full flex-col items-center justify-center overflow-hidden bg-zinc-50 text-foreground selection:bg-blue-500/20 selection:text-blue-900 transition-colors duration-300 dark:bg-[#050506] dark:selection:text-blue-200">
      {/* Interactive Infinite Grid Canvas */}
      <InfiniteGrid className="fixed inset-0 z-0" />

      {/* Radial Vignette */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-1 bg-[radial-gradient(ellipse_80%_70%_at_50%_50%,rgba(248,249,250,0.4)_0%,rgba(228,231,236,0.92)_100%)] dark:bg-[radial-gradient(ellipse_80%_70%_at_50%_50%,rgba(5,5,6,0.25)_0%,rgba(5,5,6,0.92)_100%)]"
      />

      {/* Header Bar */}
      <header className="pointer-events-none fixed inset-x-0 top-0 z-20 flex items-center justify-between p-6">
        <Link
          href="/"
          className="pointer-events-auto group inline-flex items-center gap-2 rounded-full border border-zinc-200/80 bg-white/80 px-3.5 py-1.5 text-xs font-medium text-zinc-600 shadow-xs backdrop-blur-xl transition-all duration-200 hover:border-zinc-300 hover:bg-white hover:text-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-white/5 dark:bg-[#0a0b10]/80 dark:text-zinc-400 dark:hover:border-white/20 dark:hover:bg-white/6 dark:hover:text-zinc-200"
        >
          <ArrowLeft className="size-3.5 transition-transform duration-200 group-hover:-translate-x-0.5" />
          <span>Home</span>
        </Link>

        <div className="pointer-events-auto">
          <ThemeToggle
            className="flex size-9 items-center justify-center rounded-xl border border-zinc-200/80 bg-white/80 text-zinc-600 shadow-xs backdrop-blur-xl transition-all duration-200 hover:border-zinc-300 hover:bg-white hover:text-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-white/8 dark:bg-[#0a0b10]/80 dark:text-zinc-400 dark:hover:border-white/20 dark:hover:bg-white/6 dark:hover:text-zinc-200"
            iconClassName="size-4"
            start="top-right"
            variant="circle-blur"
          />
        </div>
      </header>

      {/* Main Container */}
      <main className="relative z-10 flex w-full items-center justify-center p-4 sm:p-8">
        <div className="w-full max-w-md">
          {/* Card Frame */}
          <Card className="relative overflow-hidden rounded-3xl border border-zinc-200/80 bg-white/90 p-2 sm:p-4 shadow-2xl backdrop-blur-2xl dark:border-white/9 dark:bg-[#0a0b10]/95 dark:shadow-[0_24px_80px_-15px_rgba(0,0,0,0.95),0_0_1px_1px_rgba(255,255,255,0.06)]">
            {/* Top Specular Hairline */}
            <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-linear-to-r from-transparent via-blue-500/25 to-transparent dark:via-blue-400/30" />

            {/* Centered Logo / Icon */}
            <div className="flex justify-center pt-6">
              <div className="flex size-14 items-center justify-center rounded-2xl border border-zinc-200/80 bg-linear-to-b from-white to-zinc-100 shadow-sm dark:border-white/12 dark:from-[#161926] dark:to-[#0e1019]">
                {isExpired ? (
                  <XCircle className="size-7 text-red-500" />
                ) : (
                  <Image
                    src="/icons/logo.svg"
                    alt="DevOrbyx Logo"
                    width={28}
                    height={28}
                    priority
                    className="drop-shadow-[0_2px_8px_rgba(77,133,255,0.45)]"
                    style={{ width: "auto", height: "auto" }}
                  />
                )}
              </div>
            </div>

            {/* State 1: Invalid or Expired */}
            {isExpired ? (
              <>
                <CardHeader className="text-center pb-2">
                  <CardTitle className="text-xl font-semibold text-zinc-900 dark:text-zinc-100">
                    Invalid or Expired Invitation
                  </CardTitle>
                  <CardDescription className="mt-2 text-sm text-zinc-500 dark:text-zinc-400">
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
                  <Button render={<Link href="/" />} className="w-full h-11 rounded-xl">
                    Return to Home
                  </Button>
                </CardContent>
              </>
            ) : !currentUser ? (
              /* State 2: Logged Out */
              <>
                <CardHeader className="text-center pb-2">
                  <CardTitle className="text-xl font-semibold text-zinc-900 dark:text-zinc-100">
                    Team Invitation
                  </CardTitle>
                  <CardDescription className="mt-2 text-sm text-zinc-600 dark:text-zinc-300">
                    You have been invited to join{" "}
                    <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                      {inviteWithOrg.orgName}
                    </span>{" "}
                    as a{" "}
                    <Badge variant="outline" className="capitalize font-mono mx-1">
                      {inviteWithOrg.role}
                    </Badge>
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-6 pt-4">
                  <div className="rounded-2xl border border-zinc-200/80 bg-zinc-50/80 p-4 text-xs text-zinc-600 dark:border-white/8 dark:bg-white/3 dark:text-zinc-400 space-y-1">
                    <div className="text-zinc-500 font-mono">Invitation sent to:</div>
                    <div className="font-medium text-zinc-900 dark:text-zinc-100 font-mono">
                      {inviteWithOrg.email}
                    </div>
                  </div>

                  <div className="space-y-3">
                    <Button
                      render={
                        <Link
                          href={`/sign-in?callbackUrl=${encodeURIComponent(`/invites/${token}`)}`}
                        />
                      }
                      className="w-full h-12 rounded-xl bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-white"
                    >
                      <LogIn className="size-4 mr-2" />
                      <span>Log in or Create an account</span>
                    </Button>
                    <p className="text-center text-xs text-zinc-500 dark:text-zinc-400">
                      Please ensure you sign in with the email address listed above.
                    </p>
                  </div>
                </CardContent>
              </>
            ) : currentUser.email?.toLowerCase().trim() !==
              inviteWithOrg.email.toLowerCase().trim() ? (
              /* State 3: Logged In but Email Mismatch (Security Defense) */
              <>
                <CardHeader className="text-center pb-2">
                  <CardTitle className="text-xl font-semibold text-zinc-900 dark:text-zinc-100">
                    Account Mismatch
                  </CardTitle>
                  <CardDescription className="mt-2 text-sm text-zinc-500 dark:text-zinc-400">
                    You cannot accept this invitation with your current account.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-6 pt-4">
                  <Alert variant="warning">
                    <AlertTriangle className="size-4" />
                    <AlertTitle>Email Address Mismatch</AlertTitle>
                    <AlertDescription className="space-y-2 mt-1">
                      <p>
                        This invitation was sent to{" "}
                        <strong className="font-mono font-medium text-zinc-900 dark:text-zinc-100">
                          {inviteWithOrg.email}
                        </strong>
                        , but you are currently signed in as{" "}
                        <strong className="font-mono font-medium text-zinc-900 dark:text-zinc-100">
                          {currentUser.email}
                        </strong>
                        .
                      </p>
                      <p className="opacity-90">
                        Please switch accounts to accept this invitation.
                      </p>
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
                      className="w-full h-12 rounded-xl"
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
                <CardHeader className="text-center pb-2">
                  <div className="flex items-center justify-center gap-2 mb-2 text-xs font-mono text-blue-600 dark:text-blue-400">
                    <Building2 className="size-3.5" />
                    <span>Workspace Invitation</span>
                  </div>
                  <CardTitle className="text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">
                    {inviteWithOrg.orgName}
                  </CardTitle>
                  <CardDescription className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
                    You have been invited to join this organization on DevOrbit.
                  </CardDescription>
                </CardHeader>
                <CardContent className="pt-4">
                  <InviteAcceptanceView
                    token={token}
                    orgName={inviteWithOrg.orgName}
                    orgSlug={inviteWithOrg.orgSlug}
                    role={inviteWithOrg.role}
                    userEmail={currentUser.email || inviteWithOrg.email}
                  />
                </CardContent>
              </>
            )}
          </Card>
        </div>
      </main>
    </div>
  );
}
