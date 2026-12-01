"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { PageHeader, FilterBar, printPage } from "../kit";
import { DialogForm, SelectInput, TextInput, type Option } from "../kit/fields";
import { SimpleTable } from "../kit/simple-table";
import { today } from "../lib/format";
import { useMutate, useUI } from "../ui/feedback";
import { ScreenFrame, WithData } from "./screen";

const dayFormat = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const hours = (minutes: number) => `${Math.floor(minutes / 60)}h ${minutes % 60}m`;

function weekFor(date: string) {
  const monday = new Date(`${date}T00:00:00Z`);
  monday.setUTCDate(monday.getUTCDate() - (monday.getUTCDay() + 6) % 7);
  return Array.from({ length: 7 }, (_, offset) => {
    const day = new Date(monday);
    day.setUTCDate(day.getUTCDate() + offset);
    return { key: day.toISOString().slice(0, 10), label: dayFormat.format(day) };
  });
}

export function EmployeesScreen() {
  const { dialog } = useUI();
  const mutate = useMutate();
  const create = () => dialog(
    "New employee",
    <DialogForm columns={1} onSubmit={async ({ name, email }) => {
      await mutate({ action: "createEmployee", name, email }, { success: "Employee added" });
    }}>
      <TextInput name="name" label="Name" maxLength={120} required autoFocus />
      <TextInput name="email" label="Work email" type="email" maxLength={254} />
    </DialogForm>,
  );

  return <WithData resources={["employees"]}>{({ employees, currentUser }) => (
    <ScreenFrame>
      <PageHeader title="Employees" primary={currentUser.isOwner && <Button onClick={create}>New employee</Button>} />
      <FilterBar onPrint={printPage} />
      <SimpleTable
        cols={["Name", "Work email"]}
        rows={employees.map(({ name, email }) => [
          <span key="n" className="flex items-center gap-2.5 font-medium">
            <span className="flex size-8 items-center justify-center rounded-full bg-accent text-xs font-bold text-primary" aria-hidden>
              {name
                .split(" ")
                .filter(Boolean)
                .slice(0, 2)
                .map((w) => w[0]!.toUpperCase())
                .join("")}
            </span>
            {name}
          </span>,
          email ?? "—",
        ])}
      />
    </ScreenFrame>
  )}</WithData>;
}

export function TimeActivitiesScreen() {
  const { dialog } = useUI();
  const mutate = useMutate();
  const [date, setDate] = useState(today);
  const week = weekFor(date);
  const create = (employees: Option[]) => dialog(
    "Record time",
    <DialogForm onSubmit={async ({ employee, date, minutes, description }) => {
      await mutate({ action: "recordTimeActivity", employee, date, minutes, description }, { success: "Time recorded" });
    }}>
      <SelectInput name="employee" label="Employee" options={employees} required />
      <TextInput name="date" label="Date" type="date" defaultValue={date} required />
      <TextInput name="minutes" label="Duration in minutes" type="number" min={1} max={1440} step={1} required />
      <TextInput name="description" label="Notes" maxLength={500} />
    </DialogForm>,
  );

  return <WithData resources={["employees", "timeActivities"]}>{({ employees, timeActivities }) => {
    const dates = new Set(week.map((day) => day.key));
    const entries = timeActivities.filter((entry) => dates.has(entry.date));
    const names = new Map(employees.map(({ id, name }) => [id, name]));
    const totals = new Map<string, Map<string, number>>();
    for (const entry of entries) {
      const days = totals.get(entry.employee) ?? new Map<string, number>();
      days.set(entry.date, (days.get(entry.date) ?? 0) + entry.minutes);
      totals.set(entry.employee, days);
    }
    return (
      <ScreenFrame>
        <PageHeader title="Time activities" primary={
          <Button disabled={!employees.length} onClick={() => create(employees.map(({ id, name }) => [id, name]))}>Record time</Button>
        } />
        <FilterBar onPrint={printPage} />
        {!employees.length && <p className="text-sm text-muted-foreground">Add an employee before recording time.</p>}
        <div data-print="hide" data-print-filters>
          <TextInput label="Week containing" type="date" value={date} onChange={(e) => {
            if (e.target.value) setDate(e.target.value);
          }} />
        </div>
        <section aria-labelledby="weekly-timesheet">
          <h2 id="weekly-timesheet" className="mb-2 font-semibold">Weekly timesheet</h2>
          <SimpleTable cols={["Employee", ...week.map((day) => day.label), "Total"]} rows={employees.map(({ id, name }) => {
            const minutes = week.map((day) => totals.get(id)?.get(day.key) ?? 0);
            const total = minutes.reduce((sum, value) => sum + value, 0);
            return [
              <span key="n" className="font-medium">{name}</span>,
              ...minutes.map((m, i) => (
                <span key={i} className={m ? "inline-flex min-w-12 justify-center rounded-md bg-accent px-2 py-1 font-semibold text-accent-foreground tabular-nums" : "inline-flex min-w-12 justify-center text-muted-foreground"}>
                  {m ? hours(m) : "—"}
                </span>
              )),
              <span key="t" className="font-bold text-primary tabular-nums">{hours(total)}</span>,
            ];
          })} />
        </section>
        <section aria-labelledby="weekly-time-report">
          <h2 id="weekly-time-report" className="mb-2 font-semibold">Time activity report</h2>
          <SimpleTable cols={["Date", "Employee", "Duration", "Notes"]} rows={entries.map((entry) => [
            entry.date, names.get(entry.employee) ?? "—", hours(entry.minutes), entry.description,
          ])} />
        </section>
      </ScreenFrame>
    );
  }}</WithData>;
}
