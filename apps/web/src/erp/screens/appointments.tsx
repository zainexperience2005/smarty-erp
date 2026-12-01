"use client";

import { useState, type FormEvent } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageHeader, FilterBar, printPage } from "../kit";
import { SelectInput, TextAreaInput, TextInput, type Option } from "../kit/fields";
import { APPOINTMENT_STATUSES, type Appointment } from "../lib/appointments";
import { today } from "../lib/format";
import type { ErpData } from "../lib/types";
import { useMutate, useUI } from "../ui/feedback";
import { ScreenFrame, WithData } from "./screen";

export function AppointmentsScreen() {
  return <WithData resources={["leads", "appointments"]}>{(data) => <AppointmentList data={data} />}</WithData>;
}

function AppointmentList({ data }: { data: ErpData }) {
  const { dialog } = useUI();
  const [status, setStatus] = useState("Scheduled");
  const [search, setSearch] = useState("");
  const contactNames = new Map([...data.parties, ...data.leads].map((contact) => [contact.id, contact.name]));
  const rows = data.appointments.filter((appointment) => {
    const name = contactNames.get(appointment.customer ?? appointment.lead ?? "") ?? "";
    return (!status || status === appointment.status) &&
      [appointment.title, appointment.location, name].some((field) => field.toLowerCase().includes(search.trim().toLowerCase()));
  });

  return (
    <ScreenFrame>
      <PageHeader title="Appointments" description="All times are in Pakistan time."
        crumbs={[{ label: "Customer Hub", href: "/app/customer-hub" }, { label: "Appointments" }]}
        primary={<Button size="lg" onClick={() => dialog("Schedule appointment", <AppointmentForm data={data} />)}>Schedule appointment</Button>}
      />
      <FilterBar onPrint={printPage} />
      <div className="grid gap-3 sm:max-w-lg sm:grid-cols-2" data-print="hide" data-print-filters>
        <TextInput label="Search appointments" type="search" value={search} onChange={(event) => setSearch(event.target.value)} />
        <SelectInput label="Status" value={status} options={[["", "All statuses"], ...APPOINTMENT_STATUSES]} onChange={(event) => setStatus(event.target.value)} />
      </div>
      <div className="flex flex-col gap-5">
        {[...new Set([...rows].sort((a, b) => `${a.date}${a.start_time}`.localeCompare(`${b.date}${b.start_time}`)).map((a) => a.date))].map((day) => {
          const list = rows.filter((a) => a.date === day).sort((a, b) => a.start_time.localeCompare(b.start_time));
          const label = new Date(day + "T12:00:00").toLocaleDateString("en-GB", { weekday: "long", day: "2-digit", month: "short", year: "numeric" });
          return (
            <section key={day} className="flex flex-col gap-2">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-muted-foreground">
                <span className="rounded-md bg-accent px-2 py-0.5 text-accent-foreground">{label}</span>
                <span className="text-xs font-normal">{list.length} {list.length === 1 ? "appointment" : "appointments"}</span>
              </h2>
              <ul className="flex flex-col gap-2">
                {list.map((appointment) => {
                  const contact = contactNames.get(appointment.customer ?? appointment.lead ?? "") ?? "—";
                  return (
                    <li key={appointment.id}>
                      <button
                        type="button"
                        className="flex w-full items-center gap-4 rounded-xl border bg-card p-4 text-left shadow-card outline-none transition-all hover:-translate-y-px hover:border-primary/30 hover:shadow-md focus-visible:ring-2 focus-visible:ring-ring"
                        onClick={() => dialog(appointment.title, <AppointmentDetails data={data} appointment={appointment} contact={contact} />)}
                      >
                        <span className="flex w-20 shrink-0 flex-col text-sm tabular-nums">
                          <span className="font-bold text-primary">{appointment.start_time}</span>
                          <span className="text-xs text-muted-foreground">to {appointment.end_time}</span>
                        </span>
                        <span className="h-10 w-px bg-border" aria-hidden />
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="truncate font-semibold">{appointment.title}</span>
                          <span className="truncate text-xs text-muted-foreground">
                            {contact}
                            {appointment.location ? ` · ${appointment.location}` : ""}
                          </span>
                        </span>
                        <Badge variant="secondary">{appointment.status}</Badge>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
        {!rows.length && <p className="rounded-xl border border-dashed bg-card py-8 text-center text-sm text-muted-foreground">No appointments match these filters.</p>}
      </div>
    </ScreenFrame>
  );
}

function AppointmentForm({ data, appointment }: { data: ErpData; appointment?: Appointment }) {
  const mutate = useMutate();
  const contacts: Option[] = [
    ...data.parties.filter((party) => party.type === "Customer" && (party.active || party.id === appointment?.customer))
      .map((party): Option => [`customer:${party.id}`, `${party.name} · Customer`]),
    ...data.leads.filter((lead) => lead.id === appointment?.lead || (!lead.customer && lead.status !== "Lost"))
      .map((lead): Option => [`lead:${lead.id}`, `${lead.name} · Lead`]),
  ];
  const contact = appointment?.customer ? `customer:${appointment.customer}` : appointment?.lead ? `lead:${appointment.lead}` : "";
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const { contact, ...fields } = Object.fromEntries(new FormData(event.currentTarget));
    const [kind, id] = String(contact).split(":");
    void mutate({ action: "saveAppointment", id: appointment?.id, ...fields, lead: kind === "lead" ? id : null, customer: kind === "customer" ? id : null },
      { success: appointment ? "Appointment updated" : "Appointment scheduled" });
  }
  return (
    <form onSubmit={submit} className="grid gap-4">
      <TextInput label="Title" name="title" maxLength={160} required defaultValue={appointment?.title} />
      <SelectInput label="Lead or customer" name="contact" options={[["", "Choose a contact"], ...contacts]} required defaultValue={contact} />
      <TextInput label="Date" name="date" type="date" required defaultValue={appointment?.date ?? today()} />
      <div className="grid grid-cols-2 gap-3">
        <TextInput label="Start time (PKT)" name="start_time" type="time" required defaultValue={appointment?.start_time} />
        <TextInput label="End time (PKT)" name="end_time" type="time" required defaultValue={appointment?.end_time} />
      </div>
      <TextInput label="Location or meeting link" name="location" maxLength={500} defaultValue={appointment?.location} />
      <TextAreaInput label="Notes" name="notes" maxLength={2000} defaultValue={appointment?.notes} />
      <Button type="submit" className="justify-self-end">{appointment ? "Save changes" : "Schedule appointment"}</Button>
    </form>
  );
}

function AppointmentDetails({ data, appointment, contact }: { data: ErpData; appointment: Appointment; contact: string }) {
  const { dialog } = useUI();
  return (
    <div className="grid gap-4">
      <p className="text-sm"><strong>{contact}</strong> · {appointment.date} · {appointment.start_time}–{appointment.end_time} PKT</p>
      {appointment.location && <p className="break-words text-sm">{appointment.location}</p>}
      {appointment.notes && <p className="whitespace-pre-wrap break-words rounded-lg border bg-muted/30 p-3 text-sm">{appointment.notes}</p>}
      {appointment.status === "Scheduled" && (
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" onClick={() => dialog("Edit appointment", <AppointmentForm data={data} appointment={appointment} />)}>Edit appointment</Button>
          <Button variant="outline" onClick={() => dialog("Cancel appointment", <FinishAppointment appointment={appointment} status="Cancelled" />, { size: "sm" })}>Cancel appointment</Button>
          <Button onClick={() => dialog("Complete appointment", <FinishAppointment appointment={appointment} status="Completed" />, { size: "sm" })}>Mark completed</Button>
        </div>
      )}
    </div>
  );
}

function FinishAppointment({ appointment, status }: { appointment: Appointment; status: "Completed" | "Cancelled" }) {
  const mutate = useMutate();
  return (
    <form className="grid gap-4" onSubmit={(event) => {
      event.preventDefault();
      void mutate({ action: "finishAppointment", id: appointment.id, status }, { success: `Appointment ${status.toLowerCase()}` });
    }}>
      <p className="text-sm">Set <strong>{appointment.title}</strong> to <strong>{status}</strong>.</p>
      <Button type="submit" className="justify-self-end">{status === "Cancelled" ? "Confirm cancellation" : "Confirm completion"}</Button>
    </form>
  );
}
