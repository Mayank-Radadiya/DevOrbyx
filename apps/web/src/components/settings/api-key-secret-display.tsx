import { useState } from "react";
import { AlertTriangle, Check, Copy, ShieldCheck } from "lucide-react";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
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
    <div
      className="overflow-y-auto overscroll-contain"
      data-testid="api-key-secret-display-container"
    >
      <DialogHeader className="pr-12">
        <DialogTitle
          tabIndex={-1}
          ref={(title) => {
            title?.focus();
          }}
          className="flex items-center gap-2 font-semibold text-foreground"
        >
          <ShieldCheck aria-hidden="true" className="size-5 text-success" />
          <span>API Key Generated</span>
        </DialogTitle>
        <DialogDescription>Your new organization API key has been generated.</DialogDescription>
      </DialogHeader>

      <div className="space-y-4 px-6 pb-6">
        <Alert variant="destructive" data-testid="api-key-secret-warning">
          <AlertTriangle aria-hidden="true" className="size-4 shrink-0" />
          <AlertDescription className="font-medium leading-snug">
            Make sure to copy your API key now. You won&apos;t be able to see it again!
          </AlertDescription>
        </Alert>

        <div className="space-y-2">
          <p className="text-sm font-medium">Raw API Key Secret</p>
          <div
            className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-[var(--radius-panel)] border border-border bg-surface p-3"
            data-testid="api-key-secret-box"
          >
            <code
              className="min-w-0 flex-1 basis-36 select-all font-mono text-xs tabular-nums wrap-anywhere text-foreground"
              data-testid="raw-api-key-value"
            >
              {rawKey}
            </code>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={handleCopy}
              aria-label={copied ? "Copied! API key" : "Copy API key"}
              data-testid="copy-api-key-button"
            >
              {copied ? (
                <>
                  <Check aria-hidden="true" className="size-3.5 text-success" />
                  <span>Copied!</span>
                </>
              ) : (
                <>
                  <Copy aria-hidden="true" className="size-3.5" />
                  <span>Copy</span>
                </>
              )}
            </Button>
          </div>
        </div>

        <span role="status" className="sr-only">
          {copied ? "API key copied to clipboard." : ""}
        </span>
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
