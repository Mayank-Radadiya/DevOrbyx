import { PageHeader } from "@/components/redesign/page-header";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { InteractiveViewer } from "./interactive-viewer";

/** Renders the code path controls, file notices and line provenance viewer. */
export function RepoCodeView({
  repoId,
  file,
  refName,
  code,
  loadError,
  truncated,
}: {
  repoId: string;
  file: string;
  refName: string;
  code: string | null;
  loadError: string | null;
  truncated: boolean;
}) {
  return (
    <div className="mx-auto grid w-full min-w-0 max-w-6xl gap-5 px-4 py-6 sm:px-8">
      <PageHeader
        title="Code"
        description="Open a file and select a line number to see its provenance."
      />
      <form
        method="get"
        className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-end gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(8rem,15rem)_auto]"
      >
        <label className="col-span-2 grid min-w-0 gap-1 text-caption text-text-muted sm:col-span-1">
          File path
          <Input
            name="file"
            defaultValue={file}
            placeholder="src/auth/mfa.ts"
            autoComplete="off"
            spellCheck={false}
            className="min-h-[var(--target)] font-mono"
          />
        </label>
        <label className="grid min-w-0 gap-1 text-caption text-text-muted">
          Ref
          <Input
            name="ref"
            defaultValue={refName}
            autoComplete="off"
            spellCheck={false}
            className="min-h-[var(--target)] font-mono"
          />
        </label>
        <Button type="submit" className="min-h-[var(--target)]">
          Load
        </Button>
      </form>

      {loadError ? (
        <Alert variant="destructive" className="wrap-anywhere">
          {loadError}
        </Alert>
      ) : code !== null ? (
        <>
          {truncated && (
            <Alert className="wrap-anywhere">
              Showing the first {new Intl.NumberFormat("en").format(code.length)} characters of{" "}
              {file}.
            </Alert>
          )}
          <InteractiveViewer repoId={repoId} file={file} code={code} />
        </>
      ) : (
        <p className="rounded-xl border border-hairline bg-panel p-4 text-ui text-text-muted">
          Enter a file path to view its contents.
        </p>
      )}
    </div>
  );
}
