import type { ReactNode } from "react";

/** Reserves independent space for active members and pending invitations. */
export function TeamSettingsSections({
  members,
  invites,
}: {
  members: ReactNode;
  invites?: ReactNode;
}) {
  return (
    <>
      <section aria-labelledby="active-members-heading" className="min-w-0 space-y-4">
        <div className="space-y-1">
          <h2 id="active-members-heading" className="text-section font-medium tracking-tight">
            Active Members
          </h2>
          <p className="text-sm text-muted-foreground">
            View who has access to this workspace and which role they hold.
          </p>
        </div>
        {members}
      </section>

      {invites && (
        <section
          aria-labelledby="pending-invitations-heading"
          className="min-w-0 space-y-4 border-t border-hairline pt-6"
        >
          <div className="space-y-1">
            <h2
              id="pending-invitations-heading"
              className="text-section font-medium tracking-tight"
            >
              Pending Invitations
            </h2>
            <p className="text-sm text-muted-foreground">
              Review email invitations and their expiration dates.
            </p>
          </div>
          {invites}
        </section>
      )}
    </>
  );
}
