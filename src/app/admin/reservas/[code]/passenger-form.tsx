import { FieldError } from "../../form-ui";
import type { AdminFieldErrors } from "../../form-state";
import type { PassengerDto } from "@/lib/booking/types";

export type PassengerDraft = Record<keyof PassengerDto, string>;

const fields = [
  { name: "firstName", label: "Nombre", type: "text", required: true },
  { name: "lastName", label: "Apellido", type: "text", required: true },
  { name: "email", label: "Email (opcional)", type: "email", autoComplete: "email" },
  { name: "phone", label: "Teléfono (opcional)", type: "tel", autoComplete: "tel" },
  { name: "documentType", label: "Tipo de documento", type: "text", required: true },
  { name: "documentId", label: "Número de documento", type: "text", required: true },
  { name: "nationality", label: "Nacionalidad", type: "text" }
] as const;

type PassengerFieldsProps = {
  passenger: PassengerDraft;
  errors: AdminFieldErrors;
  disabled: boolean;
  onChange: (name: keyof PassengerDraft, value: string) => void;
  /** Reservas del aeropuerto: se reservan sin documento (#206, #208), así que puede quedar vacío. */
  optionalDocument?: boolean;
  autoFocusField?: keyof PassengerDraft;
};

export function PassengerFields({ passenger, errors, disabled, onChange, optionalDocument = false, autoFocusField }: PassengerFieldsProps) {
  return fields.map(({ name, label, type, ...attributes }) => {
    const opcional = optionalDocument && name === "documentId";
    return (
    <label key={name}>
      {opcional ? `${label} (opcional)` : label}
      <input id={name === "documentId" ? "documento" : undefined} name={name} type={type} {...attributes} {...(opcional ? { required: false } : {})} value={passenger[name]} disabled={disabled} autoFocus={autoFocusField === name}
        aria-invalid={Boolean(errors[name])} aria-describedby={errors[name] ? `${name}-error` : undefined}
        onChange={(event) => onChange(name, event.target.value)} />
      <FieldError id={`${name}-error`} message={errors[name]} />
    </label>
    );
  });
}
