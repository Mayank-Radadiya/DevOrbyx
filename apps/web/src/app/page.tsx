"use client";

import { useState } from "react";
import {
  Heart,
  SettingsIcon,
  UserIcon,
  LayoutDashboard,
  FolderKanban,
  GitBranch,
  BarChart3,
  Bot,
  Users,
  KeyRound,
  Settings,
  ChevronsUpDown,
  Plus,
  Terminal,
  Code2,
  Sparkles,
  Activity,
  CheckCircle2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tooltip } from "@/components/ui/tooltip";
import {
  Dialog,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogTrigger,
  DialogPopup,
  DialogPanel,
  DialogClose,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Dropdown, type DropdownItem } from "@/components/ui/dropdown-menu";
import {
  AnimatedSidebar,
  AnimatedSidebarContent,
  AnimatedSidebarFooter,
  AnimatedSidebarGroup,
  AnimatedSidebarGroupContent,
  AnimatedSidebarGroupLabel,
  AnimatedSidebarHeader,
  AnimatedSidebarInset,
  AnimatedSidebarMenu,
  AnimatedSidebarMenuButton,
  AnimatedSidebarMenuItem,
  AnimatedSidebarMenuSub,
  AnimatedSidebarMenuSubButton,
  AnimatedSidebarMenuSubItem,
  AnimatedSidebarProvider,
  AnimatedSidebarRail,
  AnimatedSidebarTrigger,
} from "@/components/motion/animated-sidebar";
import { DataTable, type ColumnDef } from "@/components/ui/data-table";
import { Form } from "@base-ui/react/form";
import { Field, FieldLabel } from "@/components/ui/field";
import { cn } from "@/lib/utils";
import Link from "next/link";
import { ThemeToggle } from "@/components/motion/theme-toggle";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border p-6">
      <h2 className="mb-5 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
        {title}
      </h2>
      <div className="flex flex-wrap items-center gap-4">{children}</div>
    </section>
  );
}

interface User {
  id: number;
  name: string;
  plan: string;
  progress: string;
}

const columns: ColumnDef<User>[] = [
  { key: "name", header: "User", accessor: (u) => <span className="font-medium">{u.name}</span> },
  { key: "plan", header: "Plan", accessor: (u) => u.plan },
  { key: "progress", header: "Progress", accessor: (u) => u.progress, className: "text-right" },
];

const rows: User[] = [
  { id: 1, name: "Mayank", plan: "Pro", progress: "80%" },
  { id: 2, name: "Aarav", plan: "Free", progress: "40%" },
  { id: 3, name: "Zara", plan: "Team", progress: "95%" },
];

const VISIBILITY: DropdownItem[] = [
  { value: "private", label: "Only me", hint: "default" },
  { value: "team", label: "Anyone at Acme" },
  { value: "link", label: "Anyone with the link" },
  { value: "public", label: "Public on the web", disabled: true },
];

export default function Home() {
  const [on, setOn] = useState(true);
  const [checked, setChecked] = useState(true);
  const [visibility, setVisibility] = useState<string>("private");
  const [activeNav, setActiveNav] = useState<string>("dashboard");
  const [projectsOpen, setProjectsOpen] = useState(true);
  const [sidebarVariant, setSidebarVariant] = useState<"sidebar" | "floating" | "inset">("sidebar");

  return (
    <main className="mx-auto max-w-4xl space-y-8 p-8">
      <header className="space-y-2">
        <h1 className="text-3xl font-semibold">coss ui components</h1>
        <p className="text-muted-foreground">
          Basic components from the coss library, wired up with the existing theme.
        </p>
      </header>

      <Section title="Buttons">
        <Button>Default</Button>
        <Button variant="secondary">Secondary</Button>
        <Button variant="outline">Outline</Button>
        <Button variant="ghost">Ghost</Button>
        <Button variant="destructive">Destructive</Button>
        <Button variant="link">Link</Button>
        <Button size="sm" variant="outline">
          Small
        </Button>
        <Button size="icon" variant="outline" aria-label="Settings">
          <SettingsIcon />
        </Button>
      </Section>

      <Section title="Links">
        <Link href="/sign-in">
          <Button>Sign In</Button>
        </Link>
      </Section>

      <Section title="Badges">
        <Badge>Default</Badge>
        <Badge variant="secondary">Secondary</Badge>
        <Badge variant="outline">Outline</Badge>
        <Badge variant="destructive">Destructive</Badge>
      </Section>

      <Section title="Form inputs">
        <div className="grid w-full max-w-sm items-center gap-2">
          <Label htmlFor="email">Email</Label>
          <Input id="email" type="email" placeholder="you@example.com" />
        </div>
        <div className="grid w-full max-w-sm items-center gap-2">
          <Label htmlFor="bio">Bio</Label>
          <Textarea id="bio" placeholder="Tell us about yourself…" rows={3} />
        </div>
        <div className="grid w-full max-w-sm items-center gap-2">
          <Label htmlFor="plan">Plan</Label>
          <Select defaultValue="pro">
            <SelectTrigger>
              <SelectValue placeholder="Select a plan" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="free">Free</SelectItem>
              <SelectItem value="pro">Pro</SelectItem>
              <SelectItem value="team">Team</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </Section>

      <Section title="Toggles">
        <label className="flex items-center gap-2">
          <Switch checked={on} onCheckedChange={setOn} />
          <span className="text-sm">Notifications</span>
        </label>
        <label className="flex items-center gap-2">
          <Checkbox checked={checked} onCheckedChange={(c) => setChecked(c === true)} />
          <span className="text-sm">I agree to the terms</span>
        </label>

        <ThemeToggle
          className="size-10 rounded-xl border border-border bg-background p-2.5"
          iconClassName="size-5"
        />
      </Section>

      <Section title="Avatar & Progress">
        <Avatar>
          <AvatarImage src="https://github.com/radix-ui.png" alt="@radix-ui" />
          <AvatarFallback>RD</AvatarFallback>
        </Avatar>
        <Avatar>
          <AvatarFallback>
            <UserIcon className="size-4" />
          </AvatarFallback>
        </Avatar>
        <div className="flex w-full max-w-xs items-center gap-4">
          <SettingsIcon className="size-4 text-muted-foreground" />
          <Progress value={65} className="flex-1" />
          <span className="text-sm text-muted-foreground">65%</span>
        </div>
      </Section>

      <Section title="Overlays">
        <Tooltip content="Like this post" side="top">
          <button
            type="button"
            aria-label="Like this post"
            className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-border bg-card text-foreground press"
          >
            <Heart className="h-4 w-4" />
          </button>
        </Tooltip>

        <Dialog>
          <DialogTrigger render={<Button variant="outline" />}>Open Dialog</DialogTrigger>
          <DialogPopup className="sm:max-w-sm">
            <DialogHeader>
              <DialogTitle>Edit profile</DialogTitle>
              <DialogDescription>
                Make changes to your profile here. Click save when you&apos;re done.
              </DialogDescription>
            </DialogHeader>
            <Form className="contents">
              <DialogPanel className="grid gap-4">
                <Field>
                  <FieldLabel>Name</FieldLabel>
                  <Input defaultValue="Margaret Welsh" type="text" />
                </Field>
                <Field>
                  <FieldLabel>Username</FieldLabel>
                  <Input defaultValue="@maggie.welsh" type="text" />
                </Field>
              </DialogPanel>
              <DialogFooter>
                <DialogClose render={<Button variant="ghost" />}>Cancel</DialogClose>
                <Button type="submit">Save</Button>
              </DialogFooter>
            </Form>
          </DialogPopup>
        </Dialog>

        <AlertDialog>
          <AlertDialogTrigger render={<Button variant="destructive-outline" />}>
            Delete Account
          </AlertDialogTrigger>
          <AlertDialogPopup>
            <AlertDialogHeader>
              <AlertDialogTitle>Are you absolutely sure?</AlertDialogTitle>
              <AlertDialogDescription>
                This action cannot be undone. This will permanently delete your account and remove
                your data from our servers.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogClose render={<Button variant="ghost" />}>Cancel</AlertDialogClose>
              <AlertDialogClose render={<Button variant="destructive" />}>
                Delete Account
              </AlertDialogClose>
            </AlertDialogFooter>
          </AlertDialogPopup>
        </AlertDialog>
      </Section>

      <Section title="Table">
        <Table className="max-w-xl">
          <TableHeader>
            <TableRow>
              <TableHead>User</TableHead>
              <TableHead>Plan</TableHead>
              <TableHead className="text-right">Progress</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow>
              <TableCell className="font-medium">Mayank</TableCell>
              <TableCell>Pro</TableCell>
              <TableCell className="text-right">80%</TableCell>
            </TableRow>
            <TableRow>
              <TableCell className="font-medium">Aarav</TableCell>
              <TableCell>Free</TableCell>
              <TableCell className="text-right">40%</TableCell>
            </TableRow>
            <TableRow>
              <TableCell className="font-medium">Zara</TableCell>
              <TableCell>Team</TableCell>
              <TableCell className="text-right">95%</TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </Section>

      <Section title="Cards">
        <Card className="max-w-sm">
          <CardHeader>
            <CardTitle>Project budget</CardTitle>
            <CardDescription>Monthly cap for the release train</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-semibold">$240.00</div>
            <p className="text-sm text-muted-foreground">of $500.00 used</p>
          </CardContent>
          <CardFooter>
            <Button size="sm">Manage</Button>
          </CardFooter>
        </Card>
      </Section>

      <Section title="Dropdown menu">
        <div className="w-50">
          <Dropdown
            items={VISIBILITY}
            value={visibility}
            onChange={(next) => setVisibility(next)}
          />
        </div>
      </Section>

      <Section title="Animated Sidebar">
        <div className="w-full space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
            <div className="flex items-center gap-2">
              <span className="font-medium text-foreground">Style Variant:</span>
              <div className="flex rounded-lg border border-border bg-muted/30 p-0.5">
                {(["sidebar", "floating", "inset"] as const).map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setSidebarVariant(v)}
                    className={cn(
                      "rounded-md px-2.5 py-1 font-medium capitalize transition-colors",
                      sidebarVariant === v
                        ? "bg-background text-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {v}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-center gap-1.5 font-mono text-[11px]">
              <kbd className="rounded border bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-foreground">
                ⌘B
              </kbd>
              <span>or click the toggle button to collapse/expand</span>
            </div>
          </div>

          <div className="relative h-140 w-full overflow-hidden rounded-2xl border border-border bg-background shadow-sm">
            <AnimatedSidebarProvider defaultOpen={true} className="h-full min-h-0">
              <AnimatedSidebar variant={sidebarVariant} collapsible="icon">
                <AnimatedSidebarHeader>
                  <div className="flex items-center justify-between rounded-xl px-2 py-1.5 text-left transition-colors hover:bg-muted/50">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground font-semibold shadow-xs">
                        <Sparkles className="size-4" />
                      </div>
                      <div className="min-w-0 flex-1 group-data-[state=collapsed]/sidebar:hidden">
                        <div className="truncate text-sm font-semibold text-foreground">
                          DevOrbyx
                        </div>
                        <div className="truncate text-xs text-muted-foreground">
                          Enterprise Core
                        </div>
                      </div>
                    </div>
                    <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground group-data-[state=collapsed]/sidebar:hidden" />
                  </div>
                </AnimatedSidebarHeader>

                <AnimatedSidebarContent>
                  <AnimatedSidebarGroup>
                    <AnimatedSidebarGroupLabel>Platform</AnimatedSidebarGroupLabel>
                    <AnimatedSidebarGroupContent>
                      <AnimatedSidebarMenu>
                        <AnimatedSidebarMenuItem>
                          <AnimatedSidebarMenuButton
                            isActive={activeNav === "dashboard"}
                            onClick={() => setActiveNav("dashboard")}
                            icon={<LayoutDashboard className="size-4" />}
                          >
                            Dashboard
                          </AnimatedSidebarMenuButton>
                        </AnimatedSidebarMenuItem>

                        <AnimatedSidebarMenuItem>
                          <AnimatedSidebarMenuButton
                            isActive={activeNav === "workflows"}
                            onClick={() => setActiveNav("workflows")}
                            icon={<GitBranch className="size-4" />}
                            badge="4"
                          >
                            Workflows
                          </AnimatedSidebarMenuButton>
                        </AnimatedSidebarMenuItem>

                        <AnimatedSidebarMenuItem>
                          <AnimatedSidebarMenuButton
                            isActive={activeNav.startsWith("projects")}
                            ariaExpanded={projectsOpen}
                            onClick={() => setProjectsOpen(!projectsOpen)}
                            icon={<FolderKanban className="size-4" />}
                          >
                            Projects
                          </AnimatedSidebarMenuButton>

                          <AnimatedSidebarMenuSub open={projectsOpen}>
                            <AnimatedSidebarMenuSubItem>
                              <AnimatedSidebarMenuSubButton
                                isActive={activeNav === "projects-core"}
                                onClick={() => setActiveNav("projects-core")}
                                icon={<Terminal className="size-3.5" />}
                              >
                                Core API
                              </AnimatedSidebarMenuSubButton>
                            </AnimatedSidebarMenuSubItem>

                            <AnimatedSidebarMenuSubItem>
                              <AnimatedSidebarMenuSubButton
                                isActive={activeNav === "projects-web"}
                                onClick={() => setActiveNav("projects-web")}
                                icon={<Code2 className="size-3.5" />}
                              >
                                Web Frontend
                              </AnimatedSidebarMenuSubButton>
                            </AnimatedSidebarMenuSubItem>

                            <AnimatedSidebarMenuSubItem>
                              <AnimatedSidebarMenuSubButton
                                isActive={activeNav === "projects-agent"}
                                onClick={() => setActiveNav("projects-agent")}
                                icon={<Bot className="size-3.5" />}
                              >
                                AI Engine
                              </AnimatedSidebarMenuSubButton>
                            </AnimatedSidebarMenuSubItem>
                          </AnimatedSidebarMenuSub>
                        </AnimatedSidebarMenuItem>

                        <AnimatedSidebarMenuItem>
                          <AnimatedSidebarMenuButton
                            isActive={activeNav === "analytics"}
                            onClick={() => setActiveNav("analytics")}
                            icon={<BarChart3 className="size-4" />}
                          >
                            Analytics
                          </AnimatedSidebarMenuButton>
                        </AnimatedSidebarMenuItem>

                        <AnimatedSidebarMenuItem>
                          <AnimatedSidebarMenuButton
                            isActive={activeNav === "agents"}
                            onClick={() => setActiveNav("agents")}
                            icon={<Bot className="size-4" />}
                            badge="New"
                          >
                            Autonomous Agents
                          </AnimatedSidebarMenuButton>
                        </AnimatedSidebarMenuItem>
                      </AnimatedSidebarMenu>
                    </AnimatedSidebarGroupContent>
                  </AnimatedSidebarGroup>

                  <AnimatedSidebarGroup>
                    <AnimatedSidebarGroupLabel>Management</AnimatedSidebarGroupLabel>
                    <AnimatedSidebarGroupContent>
                      <AnimatedSidebarMenu>
                        <AnimatedSidebarMenuItem>
                          <AnimatedSidebarMenuButton
                            isActive={activeNav === "team"}
                            onClick={() => setActiveNav("team")}
                            icon={<Users className="size-4" />}
                            badge="8"
                          >
                            Team Members
                          </AnimatedSidebarMenuButton>
                        </AnimatedSidebarMenuItem>

                        <AnimatedSidebarMenuItem>
                          <AnimatedSidebarMenuButton
                            isActive={activeNav === "keys"}
                            onClick={() => setActiveNav("keys")}
                            icon={<KeyRound className="size-4" />}
                          >
                            API Keys & Secrets
                          </AnimatedSidebarMenuButton>
                        </AnimatedSidebarMenuItem>

                        <AnimatedSidebarMenuItem>
                          <AnimatedSidebarMenuButton
                            isActive={activeNav === "settings"}
                            onClick={() => setActiveNav("settings")}
                            icon={<Settings className="size-4" />}
                          >
                            Settings
                          </AnimatedSidebarMenuButton>
                        </AnimatedSidebarMenuItem>
                      </AnimatedSidebarMenu>
                    </AnimatedSidebarGroupContent>
                  </AnimatedSidebarGroup>
                </AnimatedSidebarContent>

                <AnimatedSidebarFooter>
                  <div className="flex items-center gap-2.5 rounded-xl p-1 text-left transition-colors hover:bg-muted/50">
                    <Avatar className="size-8">
                      <AvatarImage src="https://github.com/shadcn.png" alt="Mayank" />
                      <AvatarFallback>MR</AvatarFallback>
                    </Avatar>
                    <div className="min-w-0 flex-1 group-data-[state=collapsed]/sidebar:hidden">
                      <div className="truncate text-xs font-semibold text-foreground">
                        Mayank Radadiya
                      </div>
                      <div className="truncate text-[11px] text-muted-foreground">Admin • Pro</div>
                    </div>
                  </div>
                </AnimatedSidebarFooter>

                <AnimatedSidebarRail />
              </AnimatedSidebar>

              <AnimatedSidebarInset className="flex flex-col overflow-y-auto">
                <header className="sticky top-0 z-10 flex h-14 shrink-0 items-center justify-between border-b border-border bg-background/80 px-4 backdrop-blur-sm">
                  <div className="flex items-center gap-3">
                    <AnimatedSidebarTrigger className="hover:bg-muted" />
                    <div className="h-4 w-px bg-border" />
                    <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <span>Platform</span>
                      <span>/</span>
                      <span className="font-semibold text-foreground capitalize">
                        {activeNav.replace("projects-", "")}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="hidden items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 text-xs text-muted-foreground sm:flex">
                      <span className="size-1.5 rounded-full bg-emerald-500 animate-pulse" />
                      <span>Cluster Live</span>
                    </div>
                    <Button size="sm" className="gap-1.5 h-8">
                      <Plus className="size-3.5" />
                      <span>Deploy</span>
                    </Button>
                  </div>
                </header>

                <div className="flex-1 space-y-4 p-6">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-lg font-semibold tracking-tight text-foreground capitalize">
                        {activeNav.replace("-", " ")} Overview
                      </h3>
                      <p className="text-xs text-muted-foreground">
                        Real-time telemetry and state synchronization for {activeNav}.
                      </p>
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-3">
                    <Card className="p-4 shadow-none">
                      <div className="flex items-center justify-between text-xs text-muted-foreground">
                        <span>Active Pipelines</span>
                        <Activity className="size-3.5 text-emerald-500" />
                      </div>
                      <div className="mt-2 text-xl font-bold">18 / 20</div>
                      <p className="mt-1 text-[11px] text-muted-foreground">+3 started today</p>
                    </Card>

                    <Card className="p-4 shadow-none">
                      <div className="flex items-center justify-between text-xs text-muted-foreground">
                        <span>Agent Latency</span>
                        <Sparkles className="size-3.5 text-indigo-500" />
                      </div>
                      <div className="mt-2 text-xl font-bold">142ms</div>
                      <p className="mt-1 text-[11px] text-emerald-600 dark:text-emerald-400">
                        99.4% SLA met
                      </p>
                    </Card>

                    <Card className="p-4 shadow-none">
                      <div className="flex items-center justify-between text-xs text-muted-foreground">
                        <span>SSE Relay Stream</span>
                        <CheckCircle2 className="size-3.5 text-sky-500" />
                      </div>
                      <div className="mt-2 text-xl font-bold">4.2k evt/s</div>
                      <p className="mt-1 text-[11px] text-muted-foreground">Port 4001 connected</p>
                    </Card>
                  </div>

                  <Card className="p-4 shadow-none">
                    <div className="flex items-center justify-between border-b pb-3">
                      <span className="text-xs font-semibold">Active Workers</span>
                      <Badge variant="outline" className="text-[10px]">
                        3 online
                      </Badge>
                    </div>
                    <div className="mt-3 space-y-2 text-xs">
                      <div className="flex items-center justify-between rounded-lg bg-muted/40 p-2">
                        <div className="flex items-center gap-2">
                          <Terminal className="size-3.5 text-muted-foreground" />
                          <span className="font-mono">agent-orchestrator-prod-01</span>
                        </div>
                        <span className="text-emerald-500 font-medium">Healthy</span>
                      </div>
                      <div className="flex items-center justify-between rounded-lg bg-muted/40 p-2">
                        <div className="flex items-center gap-2">
                          <Terminal className="size-3.5 text-muted-foreground" />
                          <span className="font-mono">sse-relay-gateway-01</span>
                        </div>
                        <span className="text-emerald-500 font-medium">Healthy</span>
                      </div>
                    </div>
                  </Card>
                </div>
              </AnimatedSidebarInset>
            </AnimatedSidebarProvider>
          </div>
        </div>
      </Section>

      <Section title="Data table">
        <DataTable columns={columns} data={rows} className="max-w-xl" caption="Team members" />
      </Section>
    </main>
  );
}
