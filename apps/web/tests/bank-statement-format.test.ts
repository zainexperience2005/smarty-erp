import { Workbook } from "exceljs";
import { expect, it } from "vitest";
import { bankStatementCsv } from "@/erp/lib/bank-statement";
import { bankStatementWorkbook } from "@/erp/lib/bank-statement-excel";
import { parseCSV } from "@/erp/lib/format";

const sample = [
  { date: "2026-11-30", description: "Office supplies", amount: -50000 },
  { date: "2026-11-30", description: "Revenue received", amount: 50000 },
];
const referenceCsv = "DATE,description,Deposit,Withdrawal,Running Balance\r\n11/30/26,Office supplies,,-500,\r\n11/30/26,Revenue received,500,,\r\n";

it("imports and exports the provided statement format, including signed withdrawals and blank balances", () => {
  expect(bankStatementCsv(sample)).toBe(referenceCsv);
  expect(parseCSV(referenceCsv)).toMatchObject([
    { date: "2026-11-30", description: "Office supplies", amount: "-500" },
    { date: "2026-11-30", description: "Revenue received", amount: "500" },
  ]);
  expect(parseCSV(referenceCsv)[0]).not.toHaveProperty("balance");
  expect(parseCSV(referenceCsv.replace(",-500,", ",500,0"))[0]).toMatchObject({ amount: "-500", balance: "0" });
});

it("keeps older imports compatible and checks invalid statement rows", () => {
  expect(parseCSV("date,reference,description,amount,value_date,balance\n2026-11-30,A,Legacy,-10.00,2026-12-01,0.00")).toMatchObject([
    { reference: "A", amount: "-10.00", value_date: "2026-12-01", balance: "0.00" },
  ]);
  expect(() => parseCSV(referenceCsv.replace("11/30/26", "02/30/26"))).toThrow("Invalid date");
  expect(() => parseCSV(referenceCsv.replace(",,\u002d500,", ",500,-500,"))).toThrow("one deposit or withdrawal");
});

it("exports a workbook with real date and number cells in the same five columns", async () => {
  const bytes = await bankStatementWorkbook(sample);
  const workbook = new Workbook();
  await workbook.xlsx.load(bytes);
  const sheet = workbook.getWorksheet("Bank transactions")!;
  expect(sheet.getRow(1).values).toEqual([, "DATE", "description", "Deposit", "Withdrawal", "Running Balance"]);
  expect(sheet.getCell("A2").value).toEqual(new Date("2026-11-30T00:00:00Z"));
  expect(sheet.getCell("A2").numFmt).toBe("mm/dd/yy");
  expect(sheet.getCell("D2").value).toBe(-500);
  expect(sheet.getCell("C3").value).toBe(500);
  expect(sheet.getCell("E2").value).toBeNull();
});
