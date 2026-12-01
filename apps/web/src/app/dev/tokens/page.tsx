import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

export const metadata: Metadata = { title: "Design tokens · Smarty ERP", robots: { index: false, follow: false } };

/** Phase 0.1 check page: shadcn components rendered with the Crossy tokens. Development only. */
export default function TokensPage() {
  if (process.env.NODE_ENV === "production") notFound();

  const swatches = [
    ["background", "bg-background"],
    ["card", "bg-card"],
    ["primary", "bg-primary"],
    ["secondary / muted / accent", "bg-secondary"],
    ["border", "bg-border"],
    ["destructive", "bg-destructive"],
    ["sidebar", "bg-sidebar"],
    ["sidebar-accent", "bg-sidebar-accent"],
  ] as const;
  const charts = ["bg-chart-1", "bg-chart-2", "bg-chart-3", "bg-chart-4", "bg-chart-5"];

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-8 p-4 sm:p-8">
      <header className="flex flex-col gap-1">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Phase 0.1 · Design tokens</p>
        <h1 className="text-3xl font-bold tracking-tight">Crossy on shadcn</h1>
        <p className="text-muted-foreground">Every component below uses only the shadcn variables in globals.css.</p>
      </header>

      <section className="flex flex-col gap-3">
        <h2 className="font-semibold">Colours</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {swatches.map(([name, cls]) => (
            <div key={name} className="overflow-hidden rounded-lg border bg-card">
              <div className={`h-12 ${cls} border-b`} />
              <p className="px-3 py-2 text-xs text-muted-foreground">{name}</p>
            </div>
          ))}
        </div>
        <div className="flex gap-2" aria-label="Chart colours">
          {charts.map((c) => (
            <div key={c} className={`h-6 flex-1 rounded-md ${c}`} />
          ))}
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="font-semibold">Buttons and badges</h2>
        <div className="flex flex-wrap items-center gap-2">
          <Button>New invoice</Button>
          <Button variant="outline">Export</Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="destructive">Delete</Button>
          <Button variant="link">Link</Button>
          <Button size="sm">Small</Button>
          <Button disabled>Disabled</Button>
        </div>
        <div className="flex flex-wrap gap-2">
          <Badge>Posted</Badge>
          <Badge variant="secondary">Draft</Badge>
          <Badge variant="outline">Approved</Badge>
          <Badge variant="destructive">Overdue</Badge>
        </div>
      </section>

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Form controls</CardTitle>
            <CardDescription>Focus rings use the brand orange.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <Label htmlFor="tok-name">Supplier name</Label>
              <Input id="tok-name" placeholder="e.g. Pixel Supply Studio" />
            </div>
            <div className="flex items-center gap-2">
              <Checkbox id="tok-check" defaultChecked />
              <Label htmlFor="tok-check">Include in reports</Label>
            </div>
            <div className="flex items-center gap-2">
              <Switch id="tok-switch" defaultChecked />
              <Label htmlFor="tok-switch">Approval workflow</Label>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Tabs and feedback</CardTitle>
            <CardDescription>Muted text stays readable on every surface.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <Tabs defaultValue="review">
              <TabsList>
                <TabsTrigger value="review">For review</TabsTrigger>
                <TabsTrigger value="categorised">Categorised</TabsTrigger>
              </TabsList>
              <TabsContent value="review" className="pt-3 text-sm text-muted-foreground">
                12 bank rows waiting.
              </TabsContent>
              <TabsContent value="categorised" className="pt-3 text-sm text-muted-foreground">
                48 rows categorised.
              </TabsContent>
            </Tabs>
            <Alert>
              <AlertTitle>Period closed</AlertTitle>
              <AlertDescription>Reopen October 2026 to post into it.</AlertDescription>
            </Alert>
            <div className="flex flex-col gap-2">
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-4 w-1/2" />
            </div>
          </CardContent>
        </Card>
      </div>

      <section className="flex flex-col gap-3">
        <h2 className="font-semibold">Table</h2>
        <div className="rounded-lg border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>No.</TableHead>
                <TableHead>Customer</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Amount</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {[
                ["15/11/2026", "1001", "Arcade Publishing", "Posted", "PKR 150,000.00"],
                ["12/11/2026", "1000", "Pixel Labs", "Draft", "PKR 42,500.00"],
                ["03/11/2026", "0999", "Northwind Games", "Overdue", "PKR 9,990.00"],
              ].map(([date, no, who, status, amount]) => (
                <TableRow key={no}>
                  <TableCell>{date}</TableCell>
                  <TableCell>{no}</TableCell>
                  <TableCell>{who}</TableCell>
                  <TableCell>
                    <Badge variant={status === "Overdue" ? "destructive" : status === "Draft" ? "secondary" : "default"}>{status}</Badge>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{amount}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </section>

      <Separator />
      <p className="text-xs text-muted-foreground">Development only — this page returns 404 in production builds.</p>
    </div>
  );
}
