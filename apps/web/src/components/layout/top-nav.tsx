"use client";

import type React from "react";
import { Header, type HeaderProps } from "./header";

export type TopNavProps = HeaderProps;

export function TopNav(props: TopNavProps): React.ReactElement {
  return <Header {...props} />;
}

export { Header };
