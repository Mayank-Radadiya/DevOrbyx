import type { Metadata } from "next";
import { SwaggerViewer } from "@/components/developers/swagger-viewer";
import { ApiReferenceView } from "./api-reference-view";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Developer API Reference | OpenAPI Specification | DevOrbyx",
  description:
    "Explore DevOrbyx's public developer REST APIs, OpenAPI 3.0 specification, Personal Access Token authentication, and interactive playground.",
  openGraph: {
    title: "DevOrbyx Developer API Reference",
    description:
      "Interactive OpenAPI 3.0 specification and Personal Access Token guides for the DevOrbyx developer platform.",
  },
};

/** Renders public REST documentation and the deferred OpenAPI viewer. */
export default function DeveloperApiPage() {
  return (
    <ApiReferenceView>
      <SwaggerViewer specUrl="/openapi.yaml" />
    </ApiReferenceView>
  );
}
