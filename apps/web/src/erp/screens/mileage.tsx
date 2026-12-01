"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { DateRangeChip, FilterBar, FilterSelect, PageHeader, inRange, type DateRange, printPage } from "../kit";
import { DialogForm, SelectInput, TextInput } from "../kit/fields";
import { SimpleTable } from "../kit/simple-table";
import { today } from "../lib/format";
import type { MileageTrip } from "../lib/types";
import { useMutate, useUI } from "../ui/feedback";
import { ScreenFrame, WithData } from "./screen";

const options = [["business", "Business"], ["personal", "Personal"]] satisfies [string, string][];
const kilometres = (metres: number) => `${(metres / 1000).toLocaleString("en-PK", { maximumFractionDigits: 3 })} km`;

export function MileageScreen() {
  const [range, setRange] = useState<DateRange>({ preset: "thisMonth" });
  const [category, setCategory] = useState("all");
  const { dialog } = useUI();
  const mutate = useMutate();
  const open = (trip?: MileageTrip) => dialog(
    trip ? "Edit trip" : "Record trip",
    <DialogForm onSubmit={async (values) => {
      await mutate({ ...values, action: "saveMileageTrip", id: trip?.id }, { success: "Trip saved" });
    }}>
      <TextInput name="date" label="Date" type="date" defaultValue={trip?.date ?? today()} required />
      <SelectInput name="category" label="Category" options={options} defaultValue={trip?.category ?? "business"} required />
      <TextInput name="origin" label="From" defaultValue={trip?.origin} maxLength={120} required />
      <TextInput name="destination" label="To" defaultValue={trip?.destination} maxLength={120} required />
      <TextInput name="kilometres" label="Distance (km)" type="number" step="0.001" min="0.001" max="9999.999" defaultValue={trip ? String(trip.metres / 1000) : undefined} required />
      <TextInput name="purpose" label="Purpose" defaultValue={trip?.purpose} maxLength={300} required />
    </DialogForm>,
  );

  return <WithData resources={["mileage"]}>{({ mileage, currentUser }) => {
    const trips = mileage.filter((trip) => inRange(trip.date, range) && (category === "all" || trip.category === category));
    return (
      <ScreenFrame>
        <PageHeader title="Mileage" primary={<Button onClick={() => open()}>Record trip</Button>} />
        <FilterBar onPrint={printPage}>
          <DateRangeChip value={range} onChange={setRange} />
          <FilterSelect label="Category" value={category} onChange={setCategory} options={[{ value: "all", label: "All trips" }, ...options.map(([value, label]) => ({ value, label }))]} />
        </FilterBar>
        <p className="text-sm font-medium">Total distance {kilometres(trips.reduce((sum, trip) => sum + trip.metres, 0))}</p>
        <SimpleTable cols={["Date", "From", "To", "Purpose", "Category", "Distance", ""]} rows={trips.map((trip) => [
          trip.date, trip.origin, trip.destination, trip.purpose, trip.category === "business" ? "Business" : "Personal", kilometres(trip.metres),
          currentUser.isOwner || currentUser.id === trip.creator ? <Button key="edit" variant="ghost" size="sm" onClick={() => open(trip)}>Edit</Button> : null,
        ])} />
      </ScreenFrame>
    );
  }}</WithData>;
}
