export type InvoiceStyle = { accent: string; showLogo: boolean; logo?: string };
export const DEFAULT_INVOICE_STYLE: InvoiceStyle = { accent: "#4f46e5", showLogo: true };
export const INVOICE_LOGO_LIMIT = 128 * 1024;
