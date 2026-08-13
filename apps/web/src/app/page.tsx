"use client";

import { useState } from "react";
import { BellIcon, Heart, SettingsIcon, UserIcon } from "lucide-react";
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
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-xl border p-6">
      <h2 className="mb-5 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
        {title}
      </h2>
      <div className="flex flex-wrap items-center gap-4">{children}</div>
    </section>
  );
}

export default function Home() {
  const [on, setOn] = useState(true);
  const [checked, setChecked] = useState(true);

  return (
    <main className="mx-auto max-w-4xl space-y-8 p-8">
      <header className="space-y-2">
        <h1 className="text-3xl font-semibold">coss ui components</h1>
        <p className="text-muted-foreground">
          Basic components from the coss library, wired up with the existing
          theme.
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
          <Checkbox
            checked={checked}
            onCheckedChange={(c) => setChecked(c === true)}
          />
          <span className="text-sm">I agree to the terms</span>
        </label>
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
          <DialogTrigger>
            <div> Open dialog</div>
          </DialogTrigger>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Edit profile</DialogTitle>
              <DialogDescription>
                Make changes to your profile here. Click save when you&apos;re
                done.
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-2">
              <Label htmlFor="d-name">Name</Label>
              <Input id="d-name" defaultValue="Mayank" />
            </div>
            <DialogFooter>
              <Button type="submit">Save changes</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <AlertDialog>
          <AlertDialogTrigger>
            <div className="text-destructive">Delete</div>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Are you absolutely sure?</AlertDialogTitle>
              <AlertDialogDescription>
                This action cannot be undone. This will permanently delete your
                account.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              {/* <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction>Continue</AlertDialogAction> */}
            </AlertDialogFooter>
          </AlertDialogContent>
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
    </main>
  );
}
