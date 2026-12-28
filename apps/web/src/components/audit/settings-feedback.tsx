import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { AuditSettingsScreen } from "./settings-screen";

/** Presents a safe error message and the existing retry action. */
export function AuditSettingsError({ message, retry }: { message: string; retry?: () => void }) {
  return (
    <div className="space-y-3">
      <Alert variant="destructive" className="wrap-anywhere">
        <AlertDescription>{message}</AlertDescription>
      </Alert>
      {retry && (
        <Button variant="outline" size="sm" onClick={retry}>
          Retry
        </Button>
      )}
    </div>
  );
}

/** Keeps the page heading and workspace shell visible after a route failure. */
export function AuditSettingsRouteError({ title, retry }: { title: string; retry: () => void }) {
  return (
    <AuditSettingsScreen title={title}>
      <AuditSettingsError
        message="This settings page could not be loaded. Please try again."
        retry={retry}
      />
    </AuditSettingsScreen>
  );
}
