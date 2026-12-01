import { expect, it } from "vitest";
import { chosenWidgets, DEFAULT_WIDGETS } from "../src/erp/lib/dashboard";

it("uses the saved widget order, drops unknown widgets and defaults when nothing is saved", () => {
  expect(chosenWidgets(undefined)).toEqual(DEFAULT_WIDGETS);
  expect(chosenWidgets(["ageing", "headline", "old-widget"])).toEqual(["ageing", "headline"]);
  expect(chosenWidgets([])).toEqual([]); // the user hid everything
});
