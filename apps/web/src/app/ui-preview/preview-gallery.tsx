import { previewScreens, resolvePreview } from "@/lib/ui-preview/manifest";
import { previewHref, previewPath } from "@/lib/ui-preview/preview-url";
import { previewBootstrapHtml, previewRuntimeConfig } from "@/lib/ui-preview/preview-runtime";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/redesign/page-header";
import { PreviewReady } from "./preview-ready";

const linkStyle = "rounded-sm text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

function FixtureLinks({ params }: { params: URLSearchParams }) {
  const current = resolvePreview(params);
  return (
    <nav aria-label="Preview fixtures" className="grid gap-4 py-4 sm:grid-cols-2 lg:grid-cols-3">
      {previewScreens.map(({ id, title, variants }) => (
        <div key={id} className="min-w-0">
          <p className="font-medium text-text">{title}</p>
          <ul className="mt-1">
            {variants.map(({ state, role, label }) => (
              <li key={`${state}/${role}`}>
                <a
                  href={previewHref(id, state, role)}
                  aria-current={current && current !== "index" && current.screen.id === id &&
                    current.variant.state === state && current.variant.role === role ? "page" : undefined}
                  className={`${linkStyle} inline-flex min-h-(--target) items-center text-caption`}
                >
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}

/** Renders the fixture index or the selected view inside the preview boundary. */
export async function PreviewGallery({ params }: { params: URLSearchParams }) {
  const selection = resolvePreview(params);
  const selected = selection && selection !== "index" ? selection : null;
  const fixture = selected ? await selected.screen.load(selected.variant) : null;
  const config = previewRuntimeConfig(selected && fixture?.reads ? {
    ...selected, variant: { ...selected.variant, reads: fixture.reads },
  } : selected);
  const View = fixture?.default;

  return (
    <>
      <div hidden dangerouslySetInnerHTML={{ __html: previewBootstrapHtml(config) }} />
      <PreviewReady key={params.toString()} config={config} />
      <a
        href="#preview-fixture"
        className="sr-only focus-visible:not-sr-only focus-visible:fixed focus-visible:start-4 focus-visible:top-2 focus-visible:z-60 focus-visible:rounded-md focus-visible:bg-primary focus-visible:p-3 focus-visible:text-primary-foreground"
      >
        Skip to fixture
      </a>
      {selected ? (
        <div className="border-b border-hairline bg-surface px-4 py-2 text-caption text-text-muted sm:px-6 xl:px-8">
          <details>
            <summary className="w-fit cursor-pointer rounded-sm py-2 text-text focus-visible:outline-2 focus-visible:outline-ring">
              Synthetic fixture · {selected.screen.title} · {selected.variant.label}
            </summary>
            <FixtureLinks params={params} />
          </details>
          <p id="preview-navigation-status" role="status" />
        </div>
      ) : null}
      <div id="preview-fixture" tabIndex={-1} className="min-w-0">
        {selected && View ? <View {...selected.variant} /> : (
          <div className="mx-auto grid max-w-7xl gap-4 px-4 py-6 sm:px-6 xl:px-8">
            <PageHeader title="UI preview" description="Choose a screen and state to inspect synthetic data." />
            {selection === null ? (
              <EmptyState title="Unknown fixture" description="Choose a registered screen, state and role from the gallery."
                action={<a className={linkStyle} href={previewPath}>Open the fixture index</a>} />
            ) : <FixtureLinks params={params} />}
          </div>
        )}
      </div>
    </>
  );
}
