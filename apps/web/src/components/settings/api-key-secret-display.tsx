import { useState } from "react";
import { AlertTriangle, Check, Copy, ShieldCheck } from "lucide-react";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { toastManager } from "@/components/ui/toast";

/**
 * Post-generation secret display. The raw key is shown exactly once and wiped
 * from memory when this step is dismissed.
 */
export function ApiKeySecretDisplay({ rawKey, onDone }: { rawKey: string; onDone: () => void }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    if (!rawKey) return;

    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(rawKey);
      } else {
        const textArea = document.createElement("textarea");
        textArea.value = rawKey;
        document.body.appendChild(textArea);
        textArea.select();
        document.execCommand("copy");
        document.body.removeChild(textArea);
      }

      setCopied(true);
      toastManager.add({
        title: "Copied to Clipboard",
        description: "API key copied to clipboard.",
        type: "success",
      });

      setTimeout(() => {
        setCopied(false);
      }, 2500);
    } catch {
      toastManager.add({
        title: "Copy Failed",
        description: "Could not automatically copy to clipboard. Please select and copy manually.",
        type: "error",
      });
    }
  };

  return (
    <div className="space-y-5" data-testid="api-key-secret-display-container">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2 font-semibold text-foreground">
          <ShieldCheck className="size-5 text-emerald-500" />
          <span>API Key Generated</span>
        </DialogTitle>
        <DialogDescription>Your new organization API key has been generated.</DialogDescription>
      </DialogHeader>

      {/* Crucial Security Warning */}
      <Alert
        variant="destructive"
        className="border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300"
        data-testid="api-key-secret-warning"
      >
        <AlertTriangle className="size-4 shrink-0 text-red-600 dark:text-red-400" />
        <AlertDescription className="text-xs font-bold leading-snug sm:text-sm">
          Make sure to copy your API key now. You won&apos;t be able to see it again!
        </AlertDescription>
      </Alert>

      {/* Heavily Styled Secret Container */}
      <div className="space-y-2">
        <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Raw API Key Secret
        </Label>
        <div
          className="flex items-center justify-between gap-3 rounded-xl border border-border/80 bg-muted/60 p-3 shadow-inner"
          data-testid="api-key-secret-box"
        >
          <pre
            className="flex-1 select-all overflow-x-auto py-1 font-mono text-xs font-semibold text-foreground"
            data-testid="raw-api-key-value"
          >
            {rawKey}
          </pre>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={handleCopy}
            className="gap-1.5 shrink-0 font-medium shadow-xs"
            data-testid="copy-api-key-button"
          >
            {copied ? (
              <>
                <Check className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>Copied!</span>
              </>
            ) : (
              <>
                <Copy className="size-3.5" />
                <span>Copy</span>
              </>
            )}
          </Button>
        </div>
      </div>

      <DialogFooter>
        <Button
          type="button"
          onClick={onDone}
          className="w-full sm:w-auto"
          data-testid="close-api-key-secret-dialog-button"
        >
          I have copied my key
        </Button>
      </DialogFooter>
    </div>
  );
}
