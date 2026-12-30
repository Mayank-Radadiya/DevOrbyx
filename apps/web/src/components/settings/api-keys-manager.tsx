"use client";

import { useHydrated } from "@/lib/hooks/use-hydrated";
import { formatSettingsTimestamp } from "@/components/settings/settings-timestamp";
import { useRef, useState } from "react";
import { AlertTriangle, KeyRound, Plus, Trash2 } from "lucide-react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { OrgApiKeyResponse } from "@/lib/validations/api-key";
import { isKeyExpired } from "./api-key-format";
import { GenerateApiKeyDialog } from "./generate-api-key-dialog";
import { useApiKeys } from "./use-api-keys";

export { formatDate, isKeyExpired } from "./api-key-format";
export { generateApiKeyFormSchema, type GenerateApiKeyFormData } from "./api-key-form";

export interface ApiKeysManagerProps {
  orgId: string;
  initialKeys?: OrgApiKeyResponse[];
  initialTime?: number;
}

/** Lists organization API keys and provides generation and revocation controls. */
export function ApiKeysManager({ orgId, initialKeys = [], initialTime }: ApiKeysManagerProps) {
  const hydrated = useHydrated();
  const { keys, keyToRevoke, setKeyToRevoke, handleKeyCreated, handleRevoke } = useApiKeys(
    orgId,
    initialKeys
  );
  const [generateDialogOpen, setGenerateDialogOpen] = useState(false);

  const generateTrigger = useRef<HTMLButtonElement>(null);
  const revokeTrigger = useRef<HTMLButtonElement>(null);

  return (
    <section
      className="min-w-0 space-y-4"
      aria-labelledby="org-api-keys"
      data-testid="api-keys-manager-container"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 space-y-2">
          <h2 id="org-api-keys" className="text-section font-medium tracking-tight">
            Organization API Keys
          </h2>
          <p className="text-sm text-muted-foreground wrap-anywhere">
            Authenticate with{" "}
            <code className="font-mono tabular-nums">Authorization: Bearer do_org_…</code>
          </p>
        </div>
        <Button
          ref={generateTrigger}
          type="button"
          onClick={() => setGenerateDialogOpen(true)}
          data-testid="generate-api-key-trigger"
        >
          <Plus aria-hidden="true" className="size-4" />
          <span>Generate New Key</span>
        </Button>
      </div>

      {keys.length === 0 ? (
        <EmptyState
          heading="h3"
          title="No organization API keys"
          description="Generate a scoped key to connect CI/CD pipelines and automation to the DevOrbyx public API."
          className="rounded-[var(--radius-panel)] border border-hairline bg-surface"
          data-testid="empty-api-key-state"
        />
      ) : (
        <Table
          aria-label="Organization API key metadata"
          className="min-w-[42rem] [&_td]:leading-5"
          data-testid="api-keys-table"
          containerProps={{
            role: "region",
            "aria-label": "Organization API keys table",
            tabIndex: 0,
            className:
              "rounded-[var(--radius-panel)] border border-hairline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
          }}
        >
          <TableHeader>
            <TableRow className="border-hairline bg-surface">
              <TableHead scope="col" className="text-xs">
                Name
              </TableHead>
              <TableHead scope="col" className="text-xs">
                Key
              </TableHead>
              <TableHead scope="col" className="text-xs">
                Scopes
              </TableHead>
              <TableHead scope="col" className="text-xs">
                Created
              </TableHead>
              <TableHead scope="col" className="text-xs">
                Last Used
              </TableHead>
              <TableHead scope="col" className="text-right text-xs">
                Actions
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody data-testid="api-keys-table-body">
            {keys.map((key) => {
              const expired = isKeyExpired(key.expiresAt, hydrated ? undefined : initialTime);

              return (
                <TableRow
                  key={key.id}
                  data-testid={`api-key-row-${key.id}`}
                  className={cn("border-hairline", expired && "bg-surface")}
                >
                  {/* Name */}
                  <TableCell className="min-w-40 py-3.5 font-medium text-foreground">
                    <div className="flex items-center gap-2">
                      <KeyRound
                        aria-hidden="true"
                        className="size-4 shrink-0 text-muted-foreground"
                      />
                      <span className="max-w-44 whitespace-normal wrap-anywhere" title={key.name}>
                        {key.name}
                      </span>
                    </div>
                  </TableCell>

                  {/* Prefix */}
                  <TableCell className="py-3.5">
                    <code
                      className="select-all rounded-md border border-hairline bg-surface px-2 py-0.5 font-mono text-xs tabular-nums text-muted-foreground"
                      data-testid={`api-key-prefix-${key.id}`}
                    >
                      {key.prefix}…
                    </code>
                  </TableCell>

                  {/* Scopes */}
                  <TableCell className="py-3.5">
                    <div className="flex flex-wrap gap-1">
                      {(key.scopes ?? []).map((scope) => (
                        <Badge
                          key={scope}
                          variant="secondary"
                          className="px-1.5 py-0 font-mono text-xs"
                        >
                          {scope}
                        </Badge>
                      ))}
                    </div>
                  </TableCell>

                  {/* Created */}
                  <TableCell className="py-3.5 tabular-nums text-xs text-muted-foreground">
                    {formatSettingsTimestamp(key.createdAt, "date")}
                  </TableCell>

                  {/* Last Used */}
                  <TableCell className="py-3.5 tabular-nums text-xs">
                    {key.lastUsedAt ? (
                      <span className="text-muted-foreground">{formatSettingsTimestamp(key.lastUsedAt, "date")}</span>
                    ) : (
                      <span className="text-muted-foreground">Never used</span>
                    )}
                  </TableCell>

                  {/* Expires + Actions */}
                  <TableCell className="py-3.5 text-right">
                    <div className="flex items-center justify-end gap-2">
                      {expired ? (
                        <Badge
                          variant="outline"
                          className="gap-1 px-2 py-0.5 text-xs font-medium text-danger"
                        >
                          <AlertTriangle aria-hidden="true" className="size-3" />
                          <span>Expired</span>
                        </Badge>
                      ) : (
                        <span className="text-xs text-muted-foreground">
                          {key.expiresAt ? `Exp. ${formatSettingsTimestamp(key.expiresAt, "date")}` : "Never expires"}
                        </span>
                      )}
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={(event) => {
                          revokeTrigger.current = event.currentTarget;
                          setKeyToRevoke(key);
                        }}
                        aria-label={`Revoke ${key.name}`}
                        data-testid={`revoke-api-key-button-${key.id}`}
                        className="h-8 gap-1.5 px-2.5 text-xs text-danger hover:text-danger"
                      >
                        <Trash2 aria-hidden="true" className="size-3.5" />
                        <span>Revoke</span>
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}

      {/* Generate API Key Dialog */}
      <GenerateApiKeyDialog
        orgId={orgId}
        open={generateDialogOpen}
        triggerRef={generateTrigger}
        onOpenChange={setGenerateDialogOpen}
        onKeyCreated={handleKeyCreated}
      />

      {/* Revoke Confirmation */}
      <Dialog open={Boolean(keyToRevoke)} onOpenChange={(open) => !open && setKeyToRevoke(null)}>
        <DialogContent
          className="motion-reduce:transition-none sm:max-w-md"
          finalFocus={() =>
            revokeTrigger.current?.isConnected
              ? revokeTrigger.current
              : (generateTrigger.current ?? false)
          }
          data-testid="revoke-api-key-dialog-content"
        >
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 font-semibold text-destructive">
              <AlertTriangle aria-hidden="true" className="text-destructive size-5" />
              <span>Revoke API Key</span>
            </DialogTitle>
            <DialogDescription className="space-y-2 pt-1 text-sm text-muted-foreground wrap-anywhere">
              <span>
                Are you sure you want to revoke the key{" "}
                <strong className="font-semibold text-foreground">
                  &ldquo;{keyToRevoke?.name}&rdquo;
                </strong>
                ?
              </span>
              <span className="block pt-1 font-medium text-destructive">
                Any integration using this key will immediately lose access. This action cannot be
                undone.
              </span>
            </DialogDescription>
          </DialogHeader>

          <DialogFooter className="gap-2 pt-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              onClick={() => setKeyToRevoke(null)}
              data-testid="cancel-revoke-api-key-button"
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={handleRevoke}
              data-testid="confirm-revoke-api-key-button"
              className="gap-1.5"
            >
              <Trash2 aria-hidden="true" className="size-3.5" />
              <span>Revoke Key</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
