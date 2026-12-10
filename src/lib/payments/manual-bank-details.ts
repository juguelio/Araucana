import { COMPANY_CUIT } from "@/lib/company";

export type ManualBankDetails = {
  holder: string;
  bank: string;
  accountType: string;
  cbu: string;
  alias: string;
  cuit: string;
};

export function getManualBankDetails(env: Record<string, string | undefined> = process.env, currency = "ARS"): ManualBankDetails | null {
  if (currency !== "ARS" && currency !== "USD") return null;
  const prefix = currency === "USD" ? "MANUAL_PAYMENT_USD_" : "MANUAL_PAYMENT_";
  const read = (key: string) => env[prefix + key]?.trim();
  const holder = read("HOLDER");
  const bank = read("BANK");
  const cbu = read("CBU") ?? "";
  const alias = read("ALIAS") ?? "";
  if (!holder || !bank || (!cbu && !alias) || (cbu && !/^\d{22}$/.test(cbu))) return null;
  return { holder, bank, cbu, alias, accountType: read("ACCOUNT_TYPE") ?? "", cuit: read("CUIT") || COMPANY_CUIT };
}
