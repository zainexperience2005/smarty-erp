import { Workbook } from "exceljs";
import { BANK_STATEMENT_COLUMNS, statementValues } from "./bank-statement";
import type { Statement } from "./types";

export async function bankStatementWorkbook(rows: Pick<Statement, "date" | "description" | "amount" | "balance">[]) {
  const workbook = new Workbook();
  const sheet = workbook.addWorksheet("Bank transactions", { views: [{ state: "frozen", ySplit: 1 }] });
  sheet.columns = BANK_STATEMENT_COLUMNS.map((header, index) => ({
    header, width: [13, 52, 15, 16, 20][index],
    style: { font: { name: "Arial", size: 11 }, numFmt: index === 0 ? "mm/dd/yy" : "General" },
  }));
  sheet.getRow(1).font = { name: "Arial", size: 11, bold: true };
  sheet.autoFilter = "A1:E1";
  for (const row of rows) {
    sheet.addRow([new Date(row.date + "T00:00:00Z"), row.description, ...statementValues(row)]);
  }
  return workbook.xlsx.writeBuffer();
}
