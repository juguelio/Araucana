import { getSetting } from "@/lib/settings/app-settings";

/** Datos legales que van en la orden de servicio de transporte. */
export type TransportCompany = {
  name: string;
  registration: string;
  address: string;
  phone: string;
  signerName: string;
  signerDocument: string;
};

export type LegalCompanies = {
  /** La empresa de viajes y turismo que contrata el servicio. */
  evyt: TransportCompany;
  /** La empresa titular de la nave, por el texto exacto de `Vehicle.owner`. */
  transport: Record<string, TransportCompany>;
};

export const LEGAL_COMPANIES_SETTING = "specialTrips.legalCompanies";

const EVYT: TransportCompany = {
  name: "La Araucana Viajes S.R.L.",
  registration: "12410",
  address: "M. Moreno 829",
  phone: "+54 297 420-285",
  signerName: "",
  signerDocument: ""
};

const TRANSPORT: Record<string, TransportCompany> = {
  "LA ARAUCANA VIAJES SRL": {
    name: "La Araucana Viajes S.R.L.",
    registration: "11986",
    address: "M. Moreno 829",
    phone: "+54 297 420-285",
    signerName: "",
    signerDocument: ""
  },
  "TROMPUL S.R.L.": {
    name: "Trompul S.R.L.",
    registration: "",
    address: "Av. San Martín 270, 1° C",
    phone: "+54 297 420-285",
    signerName: "",
    signerDocument: ""
  }
};

export const DEFAULT_LEGAL_COMPANIES: LegalCompanies = { evyt: EVYT, transport: TRANSPORT };

function parseCompanies(value: string | null): Partial<LegalCompanies> | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as Partial<LegalCompanies>;
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

/** Se puede pisar desde `AppSetting` sin migración; si no, usa los datos de los dos modelos. */
export async function getLegalCompanies(): Promise<LegalCompanies> {
  const stored = parseCompanies(await getSetting(LEGAL_COMPANIES_SETTING).catch(() => null));
  return {
    evyt: { ...EVYT, ...(stored?.evyt ?? {}) },
    transport: { ...TRANSPORT, ...(stored?.transport ?? {}) }
  };
}

export function transportCompanyFor(owner: string | null | undefined, companies: LegalCompanies): TransportCompany | null {
  if (!owner) return null;
  return companies.transport[owner] ?? null;
}
