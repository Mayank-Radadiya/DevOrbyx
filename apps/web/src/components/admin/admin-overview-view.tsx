"use client";

import { useState, type ReactNode } from "react";
import { Activity, Cpu, Building2, RadioTower } from "lucide-react";
import { Button } from "@/components/ui/button";
interface AdminOverviewViewProps {
  overview: ReactNode;
  health: ReactNode;
  tenants: ReactNode;
  live: ReactNode;
}

const overviewSections = [
  { id: "overview", label: "Overview & KPIs", icon: Activity, testId: "tab-overview" },
  { id: "health", label: "System Health & Temporal", icon: Cpu, testId: "tab-health" },
  { id: "tenants", label: "Organization Search", icon: Building2, testId: "tab-tenants" },
  { id: "live", label: "Live Ops", icon: RadioTower, testId: "tab-live-ops" },
] as const;

/** Displays the selected telemetry section and keeps the section controls available. */
export function AdminOverviewView(panels: AdminOverviewViewProps) {
  const [activeTab, setActiveTab] = useState<(typeof overviewSections)[number]["id"]>("overview");

  return (
    <div className="min-w-0 space-y-6">
      <div
        role="group"
        aria-label="Telemetry sections"
        className="flex flex-wrap gap-2 rounded-xl border border-hairline bg-surface p-1.5"
      >
        {overviewSections.map(({ id, label, icon: Icon, testId }) => (
          <Button
            key={id}
            type="button"
            size="sm"
            variant={activeTab === id ? "default" : "outline"}
            aria-pressed={activeTab === id}
            className="min-h-(--target) forced-colors:aria-pressed:border-[Highlight]"
            onClick={() => setActiveTab(id)}
            data-testid={testId}
          >
            <Icon aria-hidden="true" className="size-4" />
            {label}
          </Button>
        ))}
      </div>

      {panels[activeTab]}
    </div>
  );
}
