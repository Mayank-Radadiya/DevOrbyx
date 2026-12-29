import { notFound } from "next/navigation";

/** Keeps fixture imports behind the production 404. */
export default async function UiPreviewPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (process.env.NODE_ENV === "production") notFound();

  const { PreviewGallery } = await import("./preview-gallery");
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) {
    for (const item of Array.isArray(value) ? value : value === undefined ? [] : [value]) {
      params.append(key, item);
    }
  }

  return <PreviewGallery params={params} />;
}
