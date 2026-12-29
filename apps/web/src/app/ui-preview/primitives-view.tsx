"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ErrorState } from "@/components/errors/error-state";
import { PageHeader } from "@/components/redesign/page-header";
import { SegmentedControl } from "@/components/redesign/segmented-control";
import { longRepo, updatedOn } from "@/lib/ui-preview/fixture-data";
import { previewHref } from "@/lib/ui-preview/preview-url";

const choices = [
  { value: "all", label: "All repositories" },
  { value: "verified", label: "Verified" },
] as const;

function RepositoryControls({ saved }: { saved: boolean }) {
  const [filter, setFilter] = useState<"all" | "verified">("all");
  const [isSaved, setIsSaved] = useState(saved);
  return (
    <Card>
      <CardHeader><CardTitle>Repository controls</CardTitle></CardHeader>
      <CardContent className="grid min-w-0 gap-4">
        <div className="grid gap-2">
          <Label htmlFor="preview-repository-name">Repository name</Label>
          <Input
            id="preview-repository-name"
            name="repository"
            autoComplete="off"
            spellCheck={false}
            defaultValue="orchard-hooks"
            onChange={() => setIsSaved(false)}
          />
        </div>
        <div className="grid gap-2">
          <span id="preview-branch-label" className="text-sm font-medium">Default branch</span>
          <Select defaultValue="develop" onValueChange={() => setIsSaved(false)}>
            <SelectTrigger aria-labelledby="preview-branch-label"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="develop">develop</SelectItem>
              <SelectItem value="release">release</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <SegmentedControl label="Repository scope" options={choices} value={filter} onValueChange={setFilter} />
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" onClick={() => setIsSaved(true)}>Save repository</Button>
          <span role="status">{isSaved ? <Badge variant="success">Repository saved</Badge> : null}</span>
        </div>
      </CardContent>
    </Card>
  );
}

function RepositoryTable({ stress }: { stress: boolean }) {
  const names = stress ? Array.from({ length: 200 }, (_, index) => `${longRepo}${index + 1}`)
    : ["orchard-hooks", "orchard-docs", "orchard-api"];
  return (
    <Table className="table-fixed">
      <TableCaption>{names.length} synthetic repositories</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead scope="col" className="w-3/5">Repository</TableHead>
          <TableHead scope="col">Updated</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {names.map((name) => (
          <TableRow key={name}>
            <TableCell className="font-mono whitespace-normal wrap-anywhere">{name}</TableCell>
            <TableCell className="whitespace-normal tabular-nums">{updatedOn}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/** Exercises the shared controls, table and loading, recovery and success states. */
export default function PrimitivesView({ state, role }: { state: string; role: string }) {
  const populatedHref = previewHref("primitives", "populated", role);
  if (state === "error") {
    return <ErrorState title="Repositories could not load" description="Retry this synthetic view."
      onRetry={() => window.location.assign(populatedHref)} />;
  }
  return (
    <div className="mx-auto grid max-w-5xl min-w-0 gap-6 px-4 py-6 sm:px-6 xl:px-8">
      <PageHeader title="Repositories" />
      {state === "loading" ? (
        <div className="grid gap-3" aria-busy="true">
          <p role="status" className="text-caption text-text-muted">Loading repositories…</p>
          <Skeleton aria-hidden="true" className="h-12 motion-safe:animate-none" />
          <Skeleton aria-hidden="true" className="h-32 motion-safe:animate-none" />
        </div>
      ) : state === "empty" ? (
        <EmptyState title="No repositories" description="This workspace has 0 connected repositories."
          action={<Button render={<a href={populatedHref} />}>View sample repositories</Button>} />
      ) : (
        <Tabs defaultValue={state === "controls" ? "controls" : "repositories"}>
          <TabsList aria-label="Repository preview">
            <TabsTrigger value="repositories">Repositories</TabsTrigger>
            <TabsTrigger value="controls">Controls</TabsTrigger>
          </TabsList>
          <TabsContent value="repositories" className="grid min-w-0 gap-4 pt-4">
            {state === "success" ? <span role="status"><Badge variant="success">Repository saved</Badge></span> : null}
            <RepositoryTable stress={state === "stress"} />
          </TabsContent>
          <TabsContent value="controls" className="pt-4"><RepositoryControls saved={state === "success"} /></TabsContent>
        </Tabs>
      )}
    </div>
  );
}
