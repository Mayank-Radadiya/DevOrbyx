"use client";

import { useState } from "react";
import { Key, Plus, Trash2, AlertTriangle } from "lucide-react";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { GenerateTokenDialog } from "@/components/settings/generate-token-dialog";
import { RevokeTokenDialog } from "@/components/settings/revoke-token-dialog";
import { cn } from "@/lib/utils";
import type { PersonalAccessTokenResponse } from "@/lib/validations/token";

export interface TokenListProps {
  initialTokens?: PersonalAccessTokenResponse[] | null;
  className?: string;
}

export function formatDate(date: Date | string | null | undefined): string {
  if (!date) return "";
  const d = typeof date === "string" ? new Date(date) : date;
  if (isNaN(d.getTime())) return "";

  return `${d.toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    year: "numeric",
  })} UTC`;
}

export function isTokenExpired(expiresAt: Date | string | null | undefined): boolean {
  if (!expiresAt) return false;
  const d = typeof expiresAt === "string" ? new Date(expiresAt) : expiresAt;
  if (isNaN(d.getTime())) return false;
  return d.getTime() < Date.now();
}

export function TokenList({ initialTokens = [], className }: TokenListProps) {
  const [tokens, setTokens] = useState<PersonalAccessTokenResponse[]>(initialTokens ?? []);
  const [generateDialogOpen, setGenerateDialogOpen] = useState(false);
  const [tokenToRevoke, setTokenToRevoke] = useState<PersonalAccessTokenResponse | null>(null);
  const [revokeDialogOpen, setRevokeDialogOpen] = useState(false);

  const handleTokenCreated = (newToken: PersonalAccessTokenResponse) => {
    setTokens((prev) => [newToken, ...prev]);
  };

  const handleTokenRevoked = (revokedTokenId: string) => {
    setTokens((prev) => prev.filter((t) => t.id !== revokedTokenId));
    setTokenToRevoke(null);
  };

  const openRevokeDialog = (token: PersonalAccessTokenResponse) => {
    setTokenToRevoke(token);
    setRevokeDialogOpen(true);
  };

  return (
    <div className={cn("space-y-6", className)} data-testid="token-list-container">
      <Card variant="outline" className="bg-panel">
        <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-hairline pb-5">
          <div>
            <CardTitle
              role="heading"
              aria-level={2}
              className="text-lg font-semibold tracking-tight text-foreground flex items-center gap-2"
            >
              <Key className="size-4 text-primary" />
              <span>Active Access Tokens</span>
            </CardTitle>
            <CardDescription className="text-xs sm:text-sm text-muted-foreground mt-1">
              Tokens you have generated to authenticate with the DevOrbyx API, CLI tools, or
              external services.
            </CardDescription>
          </div>

          <Button
            type="button"
            onClick={() => setGenerateDialogOpen(true)}
            data-testid="generate-token-trigger"
            className="gap-1.5 min-h-(--target) self-start sm:self-auto font-medium"
          >
            <Plus className="size-4" />
            <span>Generate New Token</span>
          </Button>
        </CardHeader>

        <CardContent className="p-0">
          {tokens.length === 0 ? (
            /* Empty State */
            <div
              className="flex flex-col items-center justify-center p-8 sm:p-12 text-center"
              data-testid="empty-token-state"
            >
              <div className="flex size-12 items-center justify-center rounded-full bg-tint-accent text-primary mb-3.5 ring-1 ring-primary/20">
                <Key className="size-6" />
              </div>
              <h3 className="text-base font-semibold text-foreground">No personal access tokens</h3>
              <p className="text-sm text-muted-foreground max-w-sm mt-1 mb-5">
                You haven&apos;t generated any personal access tokens yet. Create one to securely
                authenticate your CLI or external CI/CD workflows.
              </p>
              <Button
                type="button"
                variant="outline"
                onClick={() => setGenerateDialogOpen(true)}
                data-testid="empty-generate-token-button"
                className="gap-1.5"
              >
                <Plus className="size-4" />
                <span>Generate New Token</span>
              </Button>
            </div>
          ) : (
            /* Tokens Table */
            <Table data-testid="tokens-table">
              <TableHeader>
                <TableRow className="border-hairline hover:bg-transparent">
                  <TableHead className="w-[28%] font-semibold text-xs text-muted-foreground">
                    Name
                  </TableHead>
                  <TableHead className="w-[20%] font-semibold text-xs text-muted-foreground">
                    Token
                  </TableHead>
                  <TableHead className="w-[14%] font-semibold text-xs text-muted-foreground">
                    Created At
                  </TableHead>
                  <TableHead className="w-[14%] font-semibold text-xs text-muted-foreground">
                    Last Used
                  </TableHead>
                  <TableHead className="w-[14%] font-semibold text-xs text-muted-foreground">
                    Expires At
                  </TableHead>
                  <TableHead className="w-[10%] text-right font-semibold text-xs text-muted-foreground">
                    Actions
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody data-testid="tokens-table-body">
                {tokens.map((token) => {
                  const expired = isTokenExpired(token.expiresAt);

                  return (
                    <TableRow
                      key={token.id}
                      data-testid={`token-row-${token.id}`}
                      className={cn("border-hairline transition-colors", expired && "bg-surface")}
                    >
                      {/* Name */}
                      <TableCell className="font-medium text-foreground py-3.5">
                        <div className="flex items-center gap-2">
                          <Key className="size-4 text-muted-foreground shrink-0" />
                          <span className="truncate max-w-[200px] sm:max-w-xs" title={token.name}>
                            {token.name}
                          </span>
                        </div>
                      </TableCell>

                      {/* Token Prefix */}
                      <TableCell className="py-3.5">
                        <code
                          className="rounded-md border border-hairline bg-surface px-2 py-0.5 font-mono text-[11px] text-muted-foreground select-all"
                          data-testid={`token-prefix-${token.id}`}
                        >
                          {token.prefix ? `${token.prefix}...` : "••••••••••••••••"}
                        </code>
                      </TableCell>

                      {/* Created At */}
                      <TableCell
                        className="text-xs text-muted-foreground py-3.5"
                        data-testid={`token-created-at-${token.id}`}
                      >
                        {formatDate(token.createdAt)}
                      </TableCell>

                      {/* Last Used */}
                      <TableCell
                        className="text-xs py-3.5"
                        data-testid={`token-last-used-${token.id}`}
                      >
                        {token.lastUsedAt ? (
                          <span className="text-muted-foreground">
                            {formatDate(token.lastUsedAt)}
                          </span>
                        ) : (
                          <span className="italic text-muted-foreground/80">Never used</span>
                        )}
                      </TableCell>

                      {/* Expires At */}
                      <TableCell className="py-3.5" data-testid={`token-expires-at-${token.id}`}>
                        {token.expiresAt ? (
                          expired ? (
                            <Badge
                              variant="destructive"
                              className="font-medium text-[11px] gap-1 px-2 py-0.5"
                              data-testid={`token-badge-expired-${token.id}`}
                            >
                              <AlertTriangle className="size-3" />
                              <span>Expired</span>
                            </Badge>
                          ) : (
                            <span className="text-xs text-muted-foreground">
                              {formatDate(token.expiresAt)}
                            </span>
                          )
                        ) : (
                          <Badge
                            variant="outline"
                            className="font-normal text-[11px] text-muted-foreground border-hairline bg-surface px-2 py-0.5"
                            data-testid={`token-badge-never-expires-${token.id}`}
                          >
                            Never
                          </Badge>
                        )}
                      </TableCell>

                      {/* Actions */}
                      <TableCell className="text-right py-3.5">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => openRevokeDialog(token)}
                          data-testid={`revoke-token-button-${token.id}`}
                          className="h-8 px-2.5 text-xs text-destructive hover:bg-tint-danger hover:text-destructive gap-1.5 transition-colors"
                        >
                          <Trash2 className="size-3.5" />
                          <span>Revoke</span>
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Generate Token Dialog */}
      <GenerateTokenDialog
        open={generateDialogOpen}
        onOpenChange={setGenerateDialogOpen}
        onTokenCreated={handleTokenCreated}
      />

      {/* Revoke Confirmation Dialog */}
      <RevokeTokenDialog
        token={tokenToRevoke}
        open={revokeDialogOpen}
        onOpenChange={setRevokeDialogOpen}
        onRevoked={handleTokenRevoked}
      />
    </div>
  );
}
