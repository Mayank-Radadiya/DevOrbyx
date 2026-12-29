"use client";

import { useEffect, useRef, type ComponentProps, type ComponentType, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import SwaggerUI from "swagger-ui-react";

type GetComponent = <Props extends object = Record<never, never>>(
  name: string,
  container?: boolean
) => ComponentType<Props>;

interface SpecMetadata {
  size: number;
}

interface SpecInfo {
  get(field: "title" | "description" | "version"): string | undefined;
  get(field: "contact" | "license"): SpecMetadata | undefined;
}

interface EmbeddedLayoutProps {
  getComponent: GetComponent;
  specSelectors: {
    info: () => SpecInfo | undefined;
    isSwagger2: () => boolean;
    isOAS3: () => boolean;
    isOAS31: () => boolean;
    loadingStatus: () => string;
    schemes: () => { size: number } | undefined;
    securityDefinitions: () => unknown;
    servers: () => { size: number } | undefined;
    specStr: () => string;
    url: () => string;
  };
  oas3Selectors: { selectedServer: () => string };
}

const infoHeadings: Components = {
  // The spec's Markdown starts at H1, below the embedded spec title at H4.
  h1: ({ children }) => <h5 className="text-ui font-medium">{children}</h5>,
  h2: ({ children }) => <h6 className="text-ui font-medium">{children}</h6>,
};

function EmbeddedInfo({ getComponent, specSelectors, oas3Selectors }: EmbeddedLayoutProps) {
  const info = specSelectors.info();
  if (!info) return null;

  const VersionStamp = getComponent<{ version: string }>("VersionStamp");
  const OpenAPIVersion = getComponent<{ oasVersion: string }>("OpenAPIVersion");
  const InfoUrl = getComponent<{ url: string; getComponent: GetComponent }>("InfoUrl");
  const Contact = getComponent<{
    data: SpecMetadata;
    url: string;
    selectedServer: string;
  }>("Contact", true);
  const License = getComponent<{
    license: SpecMetadata;
    url: string;
    selectedServer: string;
  }>("License", true);

  const contact = info.get("contact");
  const license = info.get("license");
  const version = info.get("version");
  const url = specSelectors.url();
  const selectedServer = oas3Selectors.selectedServer();

  return (
    <div className="info space-y-3">
      <h4 className="title">
        {info.get("title")}
        {version ? <VersionStamp version={version} /> : null}
        <OpenAPIVersion oasVersion="2.0" />
      </h4>
      {url ? <InfoUrl url={url} getComponent={getComponent} /> : null}
      <div className="markdown space-y-3">
        <ReactMarkdown components={infoHeadings}>{info.get("description")}</ReactMarkdown>
      </div>
      {contact?.size ? <Contact data={contact} url={url} selectedServer={selectedServer} /> : null}
      {license?.size ? (
        <License license={license} url={url} selectedServer={selectedServer} />
      ) : null}
    </div>
  );
}

function EmbeddedLayout(props: EmbeddedLayoutProps) {
  const { getComponent, specSelectors } = props;
  const Errors = getComponent("errors", true);
  const status = specSelectors.loadingStatus();
  const failed = status === "failed" || status === "failedConfig";

  if (status === "loading" || failed || !specSelectors.specStr()) {
    return (
      <div className="swagger-ui">
        {status === "loading" ? (
          <p role="status">Loading API endpoints…</p>
        ) : (
          <div role={failed ? "alert" : "status"}>
            <p>{failed ? "Failed to load API definition." : "No API definition provided."}</p>
            {failed ? <Errors /> : null}
          </div>
        )}
      </div>
    );
  }

  const SvgAssets = getComponent("SvgAssets");
  const VersionPragmaFilter = getComponent<{
    isSwagger2: boolean;
    isOAS3: boolean;
    alsoShow: ReactNode;
    children: ReactNode;
  }>("VersionPragmaFilter");
  const Servers = getComponent("ServersContainer", true);
  const Schemes = getComponent("SchemesContainer", true);
  const Authorize = getComponent("AuthorizeBtnContainer", true);
  const Filter = getComponent("FilterContainer", true);
  const Operations = getComponent("operations", true);
  const Webhooks = getComponent("Webhooks", true);
  const Models = getComponent("Models", true);
  const Row = getComponent<{ className?: string; children: ReactNode }>("Row");
  const Col = getComponent<{
    className?: string;
    mobile: number;
    desktop?: number;
    children: ReactNode;
  }>("Col");

  const hasServers = Boolean(specSelectors.servers()?.size);
  const hasSchemes = Boolean(specSelectors.schemes()?.size);
  const hasAuthorization = Boolean(specSelectors.securityDefinitions());

  return (
    <div className="swagger-ui">
      <SvgAssets />
      <VersionPragmaFilter
        isSwagger2={specSelectors.isSwagger2()}
        isOAS3={specSelectors.isOAS3()}
        alsoShow={<Errors />}
      >
        <Errors />
        <EmbeddedInfo {...props} />
        {hasServers || hasSchemes || hasAuthorization ? (
          <div className="scheme-container">
            <Col className="schemes wrapper" mobile={12}>
              {hasServers || hasSchemes ? (
                <div className="schemes-server-container">
                  {hasServers ? <Servers /> : null}
                  {hasSchemes ? <Schemes /> : null}
                </div>
              ) : null}
              {hasAuthorization ? <Authorize /> : null}
            </Col>
          </div>
        ) : null}
        <Filter />
        <div id="operations" tabIndex={-1}>
          <Row>
            <Col mobile={12} desktop={12}>
              <Operations />
            </Col>
          </Row>
          {specSelectors.isOAS31() ? (
            <Row className="webhooks-container">
              <Col mobile={12} desktop={12}>
                <Webhooks />
              </Col>
            </Row>
          ) : null}
          <Row>
            <Col mobile={12} desktop={12}>
              <Models />
            </Col>
          </Row>
        </div>
      </VersionPragmaFilter>
    </div>
  );
}

const embeddedLayout = { components: { EmbeddedLayout } };
const plugins = [embeddedLayout];
const authorizationTrigger = "button.btn.authorize, button.authorization__btn";

/** Reuses Swagger's interactive controls within the API page's existing main landmark. */
export default function SwaggerEmbedded(props: ComponentProps<typeof SwaggerUI>) {
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    let opener: HTMLButtonElement | null = null;
    let wasOpen = false;

    function rememberOpener(event: MouseEvent) {
      if (!(event.target instanceof Element)) return;
      const trigger = event.target.closest<HTMLButtonElement>(authorizationTrigger);
      if (trigger && !trigger.closest(".dialog-ux")) opener = trigger;
    }

    const updateControls = () => {
      const dialog = root.querySelector(".dialog-ux");
      dialog?.querySelector("button.close-modal")
        ?.setAttribute("aria-label", "Close authorization dialog");

      root.querySelectorAll<HTMLButtonElement>("button.expand-operation").forEach((button) => {
        const action = button.getAttribute("aria-expanded") === "true" ? "Collapse" : "Expand";
        const tag = button.closest<HTMLElement>("[data-tag]")?.dataset.tag;
        button.setAttribute("aria-label", tag ? `${action} ${tag} operations` : `${action} operations`);
      });

      if (wasOpen && !dialog) {
        const trigger = opener?.isConnected
          ? opener
          : root.querySelector<HTMLButtonElement>(".scheme-container button.btn.authorize");
        trigger?.focus({ preventScroll: true });
        opener = null;
      }
      wasOpen = Boolean(dialog);
    };

    // Swagger handles dismissal. Observe removal so every close path restores focus.
    const observer = new MutationObserver(updateControls);
    observer.observe(root, { childList: true, subtree: true, attributeFilter: ["aria-expanded"] });
    root.addEventListener("click", rememberOpener, true);
    updateControls();
    return () => {
      observer.disconnect();
      root.removeEventListener("click", rememberOpener, true);
    };
  }, []);

  return (
    <div ref={rootRef}>
      <SwaggerUI {...props} layout="EmbeddedLayout" plugins={plugins} />
    </div>
  );
}
