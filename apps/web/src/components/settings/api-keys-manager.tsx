"use client";

import { useState } from "react";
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
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { OrgApiKeyResponse } from "@/lib/validations/api-key";
import { formatDate, isKeyExpired } from "./api-key-format";
import { GenerateApiKeyDialog } from "./generate-api-key-dialog";
import { useApiKeys } from "./use-api-keys";

export { formatDate, isKeyExpired } from "./api-key-format";
export { generateApiKeyFormSchema, type GenerateApiKeyFormData } from "./api-key-form";

export interface ApiKeysManagerProps {
  orgId: string;
  initialKeys?: OrgApiKeyResponse[];
}

/** Lists organization API keys and provides generation and revocation controls. */
export function ApiKeysManager({ orgId, initialKeys = [] }: ApiKeysManagerProps) {
  const { keys, keyToRevoke, setKeyToRevoke, handleKeyCreated, handleRevoke } = useApiKeys(
    orgId,
    initialKeys
  );
  const [generateDialogOpen, setGenerateDialogOpen] = useState(false);

  return (
    <div className="space-y-4" data-testid="api-keys-manager-container">
      <div className="flex items-center justify-between gap-4">
        <p className="text-xs text-muted-foreground sm:text-sm">
          Keys authenticate with <code className="font-mono">Authorization: Bearer do_org_…</code>
        </p>
        <Button
          type="button"
          onClick={() => setGenerateDialogOpen(true)}
          data-testid="generate-api-key-trigger"
          className="gap-1.5 font-medium shadow-xs"
        >
          <Plus className="size-4" />
          <span>Generate New Key</span>
        </Button>
      </div>

      {keys.length === 0 ? (
        <div
          className="flex flex-col items-center justify-center p-8 text-center"
          data-testid="empty-api-key-state"
        >
          <div className="mb-3.5 flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary ring-1 ring-primary/20">
            <KeyRound className="size-6" />
          </div>
          <h3 className="text-base font-semibold text-foreground">No organization API keys</h3>
          <p className="mt-1 mb-5 max-w-sm text-sm text-muted-foreground">
            Create a scoped key to connect CI/CD pipelines and automation to the DevOrbit public
            API.
          </p>
        </div>
      ) : (
        <Table data-testid="api-keys-table">
          <TableHeader>
            <TableRow className="border-border/60 hover:bg-transparent">
              <TableHead className="w-[24%] font-semibold text-xs text-muted-foreground">
                Name
              </TableHead>
              <TableHead className="w-[16%] font-semibold text-xs text-muted-foreground">
                Key
              </TableHead>
              <TableHead className="w-[22%] font-semibold text-xs text-muted-foreground">
                Scopes
              </TableHead>
              <TableHead className="w-[12%] font-semibold text-xs text-muted-foreground">
                Created
              </TableHead>
              <TableHead className="w-[12%] font-semibold text-xs text-muted-foreground">
                Last Used
              </TableHead>
              <TableHead className="w-[14%] text-right font-semibold text-xs text-muted-foreground">
                Actions
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody data-testid="api-keys-table-body">
            {keys.map((key) => {
              const expired = isKeyExpired(key.expiresAt);

              return (
                <TableRow
                  key={key.id}
                  data-testid={`api-key-row-${key.id}`}
                  className={cn(
                    "border-border/60 transition-colors",
                    expired && "bg-muted/20 opacity-60"
                  )}
                >
                  {/* Name */}
                  <TableCell className="py-3.5 font-medium text-foreground">
                    <div className="flex items-center gap-2">
                      <KeyRound className="size-4 shrink-0 text-muted-foreground" />
                      <span className="max-w-[180px] truncate" title={key.name}>
                        {key.name}
                      </span>
                    </div>
                  </TableCell>

                  {/* Prefix */}
                  <TableCell className="py-3.5">
                    <code
                      className="select-all rounded-md border border-border/80 bg-muted/60 px-2 py-0.5 font-mono text-[11px] text-muted-foreground"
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
                          className="px-1.5 py-0 font-mono text-[10px]"
                        >
                          {scope}
                        </Badge>
                      ))}
                    </div>
                  </TableCell>

                  {/* Created */}
                  <TableCell className="py-3.5 text-xs text-muted-foreground">
                    {formatDate(key.createdAt)}
                  </TableCell>

                  {/* Last Used */}
                  <TableCell className="py-3.5 text-xs">
                    {key.lastUsedAt ? (
                      <span className="text-muted-foreground">{formatDate(key.lastUsedAt)}</span>
                    ) : (
                      <span className="italic text-muted-foreground/80">Never used</span>
                    )}
                  </TableCell>

                  {/* Expires + Actions */}
                  <TableCell className="py-3.5 text-right">
                    <div className="flex items-center justify-end gap-2">
                      {expired ? (
                        <Badge
                          variant="destructive"
                          className="gap-1 px-2 py-0.5 text-[11px] font-medium"
                        >
                          <AlertTriangle className="size-3" />
                          <span>Expired</span>
                        </Badge>
                      ) : (
                        <span className="text-xs text-muted-foreground">
                          {key.expiresAt ? `Exp. ${formatDate(key.expiresAt)}` : "Never expires"}
                        </span>
                      )}
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setKeyToRevoke(key)}
                        data-testid={`revoke-api-key-button-${key.id}`}
                        className="h-8 gap-1.5 px-2.5 text-xs text-destructive transition-colors hover:bg-destructive/10 hover:text-destructive"
                      >
                        <Trash2 className="size-3.5" />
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
        onOpenChange={setGenerateDialogOpen}
        onKeyCreated={handleKeyCreated}
      />

      {/* Revoke Confirmation */}
      <Dialog open={Boolean(keyToRevoke)} onOpenChange={(open) => !open && setKeyToRevoke(null)}>
        <DialogContent className="sm:max-w-md" data-testid="revoke-api-key-dialog-content">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 font-semibold text-destructive">
              <AlertTriangle className="text-destructive size-5" />
              <span>Revoke API Key</span>
            </DialogTitle>
            <DialogDescription className="space-y-2 pt-1 text-sm text-muted-foreground">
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
              <Trash2 className="size-3.5" />
              <span>Revoke Key</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
