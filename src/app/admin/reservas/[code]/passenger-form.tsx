import { FieldError } from "../../form-ui";
import type { AdminFieldErrors } from "../../form-state";
import type { PassengerDto } from "@/lib/booking/types";
import { internationalPhoneInput, normalizePassengerPhone } from "@/lib/booking/passenger-contact";
import { dialCodeForInternationalPhone } from "@/lib/booking/phone-countries";
import { initialPassenger, PassengerPhoneFields, type PassengerForm } from "@/app/reservar/[slug]/passenger-fields";

const fields = [
  { name: "firstName", label: "Nombre", type: "text", required: true },
  { name: "lastName", label: "Apellido", type: "text", required: true },
  { name: "email", label: "Email (opcional)", type: "email", autoComplete: "email" },
  { name: "phone", label: "Teléfono (opcional)", type: "tel", autoComplete: "tel" },
  { name: "documentType", label: "Tipo de documento", type: "text", required: true },
  { name: "documentId", label: "Número de documento", type: "text", required: true },
  { name: "nationality", label: "Nacionalidad", type: "text" }
] as const;

export function borradorDePasajero(passenger: PassengerDto): PassengerForm {
  const stored = passenger.phone.trim();
  const number = normalizePassengerPhone(stored) ?? (stored.startsWith("54") ? normalizePassengerPhone(`+${stored}`) : null);
  const prefix = number && dialCodeForInternationalPhone(number);
  return {
    ...passenger, nationality: passenger.nationality ?? "",
    phoneCountryCode: prefix || (internationalPhoneInput(passenger.phone) ? "" : initialPassenger.phoneCountryCode),
    phone: prefix && number ? number.slice(prefix.length) : passenger.phone
  };
}

export function cambiosDePasajero(initial: PassengerForm, draft: PassengerForm) {
  const changes: Record<string, string> = {};
  for (const { name } of fields) {
    if (draft[name].trim() !== initial[name].trim()) changes[name] = draft[name];
  }
  if ("phone" in changes || (draft.phone.trim() && initial.phoneCountryCode !== draft.phoneCountryCode)) {
    changes.phone = draft.phone;
    changes.phoneCountryCode = draft.phoneCountryCode;
  }
  return Object.entries(changes);
}

type PassengerFieldsProps = {
  passenger: PassengerForm;
  errors: AdminFieldErrors;
  disabled: boolean;
  onChange: (name: keyof PassengerForm, value: string) => void;
  /** Reservas del aeropuerto: se reservan sin documento (#206, #208), así que puede quedar vacío. */
  groupContact?: boolean;
  optionalDocument?: boolean;
  autoFocusField?: keyof PassengerForm;
};

export function PassengerFields({ passenger, errors, disabled, onChange, optionalDocument = false, groupContact = false, autoFocusField }: PassengerFieldsProps) {
  return fields.map(({ name, label, type, ...attributes }) => {
    if (groupContact && name === "lastName") return null;
    if (name === "phone") return <PassengerPhoneFields key={name} passenger={passenger} fieldErrors={errors}
      disabled={disabled} label={groupContact ? "Teléfono de contacto" : undefined} optional={!groupContact} onChange={onChange} />;
    const opcional = optionalDocument && name === "documentId";
    return (
    <label key={name}>
      {groupContact && name === "firstName" ? "Referente del grupo" : opcional ? `${label} (opcional)` : label}
      <input id={name === "documentId" ? "documento" : undefined} name={name} type={type} {...attributes} {...(opcional ? { required: false } : {})} value={passenger[name]} disabled={disabled} autoFocus={autoFocusField === name}
        aria-invalid={Boolean(errors[name])} aria-describedby={errors[name] ? `${name}-error` : undefined}
        onChange={(event) => onChange(name, event.target.value)} />
      <FieldError id={`${name}-error`} message={errors[name]} />
    </label>
    );
  });
}
