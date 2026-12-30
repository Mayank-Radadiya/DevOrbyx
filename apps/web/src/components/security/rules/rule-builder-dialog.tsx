"use client";

import React, { useEffect, useState, useTransition } from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Code2,
  FileCode,
  Loader2,
  Plus,
  Shield,
  Sparkles,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { toastManager } from "@/components/ui/toast";
import type { ActionResult, CustomRuleInput } from "@/app/dashboard/[slug]/settings/security/rules/actions";
import type { CustomRule, CustomRuleSeverity } from "@/db";

export interface RuleBuilderDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  createAction?: (input: CustomRuleInput) => Promise<ActionResult<CustomRule>>;
  updateAction?: (ruleId: string, input: CustomRuleInput) => Promise<ActionResult<CustomRule>>;
  ruleToEdit?: CustomRule | null;
  onSuccess?: (rule: CustomRule) => void;
}

interface SandboxMatch {
  match: string;
  index: number;
  line: number;
  column: number;
}

interface SandboxResult {
  valid: boolean;
  timedOut?: boolean;
  error?: string;
  matches?: SandboxMatch[];
  count?: number;
}

/** Edits a rule through the handlers supplied by the workspace route. */
export function RuleBuilderDialog({
  open,
  onOpenChange,
  createAction,
  updateAction,
  ruleToEdit,
  onSuccess,
}: RuleBuilderDialogProps) {
  const isEditing = !!ruleToEdit;

  const [name, setName] = useState(ruleToEdit?.name || "");
  const [description, setDescription] = useState(ruleToEdit?.description || "");
  const [regexPattern, setRegexPattern] = useState(ruleToEdit?.regexPattern || "");
  const [fileGlob, setFileGlob] = useState(ruleToEdit?.fileGlob || "*");
  const [severity, setSeverity] = useState<CustomRuleSeverity>(
    (ruleToEdit?.severity as CustomRuleSeverity) || "medium"
  );
  const [isActive, setIsActive] = useState(ruleToEdit?.isActive ?? true);

  // Live Sandbox state
  const [sampleText, setSampleText] = useState(
    "// Sample Code Sandbox\nimport hashlib\n\ndef create_hash(password):\n    return hashlib.md5(password.encode())\n"
  );
  const [sandboxResult, setSandboxResult] = useState<SandboxResult | null>(null);
  const [isTesting, setIsTesting] = useState(false);

  const [isPending, startTransition] = useTransition();

  // Reset form when dialog opens/changes
  useEffect(() => {
    if (open) {
      if (ruleToEdit) {
        setName(ruleToEdit.name);
        setDescription(ruleToEdit.description);
        setRegexPattern(ruleToEdit.regexPattern);
        setFileGlob(ruleToEdit.fileGlob);
        setSeverity(ruleToEdit.severity as CustomRuleSeverity);
        setIsActive(ruleToEdit.isActive);
      } else {
        setName("");
        setDescription("");
        setRegexPattern("");
        setFileGlob("*");
        setSeverity("medium");
        setIsActive(true);
      }
      setSandboxResult(null);
    }
  }, [open, ruleToEdit]);

  // Debounced live regex evaluation sandbox (300ms)
  useEffect(() => {
    if (!open || !regexPattern.trim()) {
      setSandboxResult(null);
      return;
    }

    const timer = setTimeout(async () => {
      setIsTesting(true);
      try {
        const res = await fetch("/api/rules/test", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            pattern: regexPattern,
            text: sampleText,
          }),
        });

        if (res.ok) {
          const data: SandboxResult = await res.json();
          setSandboxResult(data);
        } else {
          const errData = await res.json();
          setSandboxResult({
            valid: false,
            error: errData.error || "Failed to evaluate regex",
          });
        }
      } catch {
        setSandboxResult({
          valid: false,
          error: "Network error testing regex",
        });
      } finally {
        setIsTesting(false);
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [open, regexPattern, sampleText]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    if (!name.trim()) {
      toastManager.add({
        title: "Validation Error",
        description: "Rule name is required.",
        type: "error",
      });
      return;
    }
    if (!description.trim()) {
      toastManager.add({
        title: "Validation Error",
        description: "Rule description is required.",
        type: "error",
      });
      return;
    }
    if (!regexPattern.trim()) {
      toastManager.add({
        title: "Validation Error",
        description: "Regex pattern is required.",
        type: "error",
      });
      return;
    }

    const payload: CustomRuleInput = {
      name: name.trim(),
      description: description.trim(),
      regexPattern: regexPattern.trim(),
      fileGlob: fileGlob.trim() || "*",
      severity,
      isActive,
    };

    startTransition(async () => {
      try {
        const res = ruleToEdit
          ? await updateAction?.(ruleToEdit.id, payload)
          : await createAction?.(payload);

        if (res?.ok && res.data) {
          toastManager.add({
            title: isEditing ? "Rule Updated" : "Rule Created",
            description: `Custom security rule "${payload.name}" has been saved.`,
            type: "success",
          });
          onSuccess?.(res.data);
          onOpenChange(false);
        } else {
          toastManager.add({
            title: "Save Failed",
            description: res?.error || "Could not save custom rule.",
            type: "error",
          });
        }
      } catch {
        toastManager.add({
          title: "Error",
          description: "An unexpected error occurred while saving rule.",
          type: "error",
        });
      }
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90dvh] overflow-y-auto">
        <form onSubmit={handleSubmit} className="space-y-5">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-xl font-semibold">
              <Shield className="size-5 text-primary" />
              {isEditing ? "Edit Custom Policy Rule" : "Create Custom Policy Rule"}
            </DialogTitle>
            <DialogDescription>
              Define deterministic regex patterns to enforce organization-wide coding standards and
              ban insecure APIs during code analysis and PR reviews.
            </DialogDescription>
          </DialogHeader>

          {/* Form Grid */}
          <div className="space-y-4">
            {/* Rule Name & Severity */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="sm:col-span-2 space-y-1.5">
                <Label htmlFor="rule-name" className="text-xs font-semibold">
                  Rule Name <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="rule-name"
                  placeholder="e.g. Ban MD5 Hashing"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="h-9 text-sm"
                  required
                  data-testid="rule-name-input"
                />
              </div>

              <div className="space-y-1.5">
                <p id="rule-severity-label" className="text-xs font-semibold">
                  Severity
                </p>
                <Select
                  value={severity}
                  onValueChange={(val) => val && setSeverity(val as CustomRuleSeverity)}
                >
                  <SelectTrigger
                    aria-labelledby="rule-severity-label"
                    className="h-9 w-full text-sm"
                    data-testid="rule-severity-select"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="critical">Critical</SelectItem>
                    <SelectItem value="high">High</SelectItem>
                    <SelectItem value="medium">Medium</SelectItem>
                    <SelectItem value="low">Low</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Description */}
            <div className="space-y-1.5">
              <Label htmlFor="rule-description" className="text-xs font-semibold">
                Description & Remediation Guidance <span className="text-destructive">*</span>
              </Label>
              <Textarea
                id="rule-description"
                placeholder="Explain why this rule exists and provide actionable remediation advice for developers..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={2}
                className="text-sm resize-none"
                required
                data-testid="rule-description-textarea"
              />
            </div>

            {/* File Glob & Regex Pattern */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label
                  htmlFor="rule-glob"
                  className="text-xs font-semibold flex items-center gap-1"
                >
                  <FileCode className="size-3.5 text-muted-foreground" />
                  File Glob
                </Label>
                <Input
                  id="rule-glob"
                  placeholder="*.py, src/**/*.js, *"
                  value={fileGlob}
                  onChange={(e) => setFileGlob(e.target.value)}
                  className="h-9 font-mono text-xs"
                  data-testid="rule-glob-input"
                />
              </div>

              <div className="sm:col-span-2 space-y-1.5">
                <Label
                  htmlFor="rule-pattern"
                  className="text-xs font-semibold flex items-center gap-1"
                >
                  <Code2 className="size-3.5 text-muted-foreground" />
                  Regex Pattern <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="rule-pattern"
                  placeholder="e.g. hashlib\.md5\( or \beval\("
                  value={regexPattern}
                  onChange={(e) => setRegexPattern(e.target.value)}
                  className="h-9 font-mono text-xs"
                  required
                  data-testid="rule-pattern-input"
                />
              </div>
            </div>

            {/* Active Toggle Switch */}
            <div className="flex items-center justify-between gap-3 rounded-lg border border-border p-3 bg-muted/20">
              <div className="space-y-0.5">
                <Label
                  htmlFor="rule-active-switch"
                  className="text-xs font-semibold cursor-pointer"
                >
                  Rule Active Status
                </Label>
                <p className="text-xs text-muted-foreground">
                  When enabled, this rule will be evaluated on incoming pull requests and commit
                  pushes.
                </p>
              </div>
              <Switch
                id="rule-active-switch"
                checked={isActive}
                onCheckedChange={setIsActive}
                data-testid="rule-active-switch"
              />
            </div>

            {/* LIVE REGEX SANDBOX */}
            <div className="rounded-(--radius-panel) border border-border bg-surface p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2" role="status">
                <div className="flex items-center gap-1.5">
                  <Sparkles className="size-4 text-primary" />
                  <span className="text-xs font-semibold uppercase tracking-wider text-primary">
                    Live Regex Sandbox
                  </span>
                </div>

                {/* Match indicator / status badge */}
                {isTesting ? (
                  <Badge variant="outline" className="text-[11px] gap-1">
                    <Loader2 className="size-3 animate-spin motion-reduce:animate-none" />
                    Testing...
                  </Badge>
                ) : sandboxResult ? (
                  sandboxResult.timedOut ? (
                    <Badge variant="warning" className="text-[11px] gap-1">
                      <AlertTriangle className="size-3" />
                      ReDoS Timeout (Evaluation took too long)
                    </Badge>
                  ) : !sandboxResult.valid ? (
                    <Badge variant="error" className="text-[11px] gap-1">
                      <AlertCircle className="size-3" />
                      Invalid Regex Syntax
                    </Badge>
                  ) : (sandboxResult.count || 0) > 0 ? (
                    <Badge variant="success" className="text-[11px] gap-1 font-semibold">
                      <CheckCircle2 className="size-3" />
                      {sandboxResult.count} Match{(sandboxResult.count || 0) === 1 ? "" : "es"}{" "}
                      Detected
                    </Badge>
                  ) : (
                    <Badge variant="secondary" className="text-[11px]">
                      No Matches in Sample
                    </Badge>
                  )
                ) : null}
              </div>

              {/* Sample Code Textarea */}
              <div className="space-y-1">
                <Label
                  htmlFor="sandbox-sample"
                  className="text-[11px] text-muted-foreground font-medium"
                >
                  Test sample code snippet against your pattern:
                </Label>
                <Textarea
                  id="sandbox-sample"
                  placeholder="Paste sample code here to verify matches in real-time..."
                  value={sampleText}
                  onChange={(e) => setSampleText(e.target.value)}
                  rows={4}
                  className="font-mono text-xs bg-background resize-y"
                  data-testid="sandbox-sample-textarea"
                />
              </div>

              {/* Sandbox Match Details */}
              {sandboxResult?.valid && (sandboxResult.count || 0) > 0 && (
                <div className="space-y-1.5 pt-1">
                  <span className="text-[11px] font-semibold text-foreground">
                    Matched Instances:
                  </span>
                  <div className="max-h-24 overflow-y-auto space-y-1 rounded-md bg-background/80 p-2 border border-border text-xs font-mono">
                    {sandboxResult.matches?.slice(0, 10).map((m, idx) => (
                      <div key={idx} className="flex items-center gap-2 text-[11px]">
                        <span className="text-muted-foreground">
                          Line {m.line}:{m.column}
                        </span>
                        <code className="bg-surface text-warning wrap-anywhere min-w-0 px-1 py-0.5 rounded font-semibold">
                          {m.match}
                        </code>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Sandbox Error Message */}
              {sandboxResult && !sandboxResult.valid && sandboxResult.error && (
                <Alert variant="destructive">
                  <AlertDescription className="wrap-anywhere font-mono text-xs">
                    {sandboxResult.error}
                  </AlertDescription>
                </Alert>
              )}
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isPending}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={isPending} data-testid="save-rule-btn">
              {isPending ? (
                <>
                  <Loader2 className="mr-1.5 size-3.5 animate-spin motion-reduce:animate-none" />
                  Saving Rule...
                </>
              ) : isEditing ? (
                "Update Rule"
              ) : (
                <>
                  <Plus className="mr-1.5 size-3.5" />
                  Create Rule
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
