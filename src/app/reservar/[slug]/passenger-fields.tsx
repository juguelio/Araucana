"use client";

import { useMemo, useState, type ChangeEvent, type KeyboardEvent } from "react";
import { PassengerEmailField } from "@/components/passenger-email-field";
import { emailFormatError, isPassengerEmailValid } from "@/lib/booking/passenger-email";
import { PhoneCountryPicker } from "@/components/phone-country-picker";
import { dialCodeForInternationalPhone } from "@/lib/booking/phone-countries";
import { getCountryOptions } from "@/lib/booking/nationality-countries";
import { internationalPhoneInput, normalizePassengerPhone, passengerDocumentError, passengerPhoneWithCountry, phoneFormatError } from "@/lib/booking/passenger-contact";
import type { CreateReservationInput } from "@/lib/booking/validation";

/**
 * Datos del pasajero, compartidos por los dos checkouts (reservas comunes y aeropuerto).
 *
 * Vive acá y no en cada formulario para que sean el **mismo** formulario: mismos campos, mismo
 * orden, mismos textos y mismas validaciones. Si un módulo cambia algo, cambia en los dos.
 */

export type PassengerForm = {
  firstName: string;
  lastName: string;
  email: string;
  phoneCountryCode: string;
  phone: string;
  documentType: string;
  documentId: string;
  nationality: string;
};

export type PassengerFieldErrors = Partial<Record<keyof PassengerForm, string>>;

export const initialPassenger: PassengerForm = {
  firstName: "",
  lastName: "",
  email: "",
  phoneCountryCode: "+54",
  phone: "",
  documentType: "DNI",
  documentId: "",
  nationality: "Argentina"
};

const nationalityOptionsCache = getCountryOptions();

function normalizeCheckoutPhone({ phone, phoneCountryCode }: PassengerForm) {
  if (!phoneCountryCode && !internationalPhoneInput(phone)) return null;
  return normalizePassengerPhone(passengerPhoneWithCountry(phone, phoneCountryCode));
}

export function normalizeSearchValue(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export function getNationalityOptions() {
  return nationalityOptionsCache;
}

export function filterNationalityOptions(query: string) {
  const normalizedQuery = normalizeSearchValue(query);

  if (!normalizedQuery) {
    return getNationalityOptions();
  }

  return getNationalityOptions().filter((option) => normalizeSearchValue(option).includes(normalizedQuery));
}

export function validateCheckoutPassenger(
  passenger: PassengerForm,
  optionalIdentity = false,
  optionalDocument = false,
  groupContact = false
): PassengerFieldErrors {
  const errors: PassengerFieldErrors = {};

  if (passenger.firstName.trim().length < 2) {
    errors.firstName = groupContact ? "Ingresá el referente del grupo." : "Ingresa el nombre del pasajero.";
  }

  if (!groupContact && passenger.lastName.trim().length < 2) {
    errors.lastName = "Ingresa el apellido del pasajero.";
  }

  if (!isPassengerEmailValid(passenger.email, optionalIdentity)) {
    errors.email = emailFormatError;
  }

  if (!passenger.phoneCountryCode && !internationalPhoneInput(passenger.phone)) {
    errors.phoneCountryCode = "Selecciona el codigo de pais.";
  } else if (!normalizeCheckoutPhone(passenger)) {
    errors.phone = phoneFormatError;
  }

  if (!passenger.documentType) {
    errors.documentType = "Selecciona el tipo de documento.";
  }

  // El documento es obligatorio siempre, también cuando la reserva la carga el panel (#122): sin esto
  // la orden de servicio del chofer salía con «—» en la mayoría de las ventas cargadas a mano.
  // En el ida y vuelta se pide sin documento (17-nov): el pasajero suele cargar los dos tramos de
  // apuro y el chofer igual lo tiene por nombre y teléfono.
  // Opcional quiere decir que puede quedar vacío, no que se acepte cualquier cosa: si lo cargan,
  // se valida acá igual que en el servidor, y el error queda al lado del campo.
  const documentError = passengerDocumentError(passenger.documentType, passenger.documentId, optionalDocument);
  if (documentError) errors.documentId = documentError;

  return errors;
}

export function buildPassengerPayload(passenger: PassengerForm): CreateReservationInput["passenger"] {
  return {
    firstName: passenger.firstName.trim(),
    lastName: passenger.lastName.trim(),
    email: passenger.email.trim(),
    phone: normalizeCheckoutPhone(passenger) ?? passengerPhoneWithCountry(passenger.phone, passenger.phoneCountryCode),
    documentType: passenger.documentType,
    documentId: passenger.documentId.trim(),
    nationality: passenger.nationality.trim() || undefined
  };
}

/** Identidad mínima de un acompañante (#472): sin email ni teléfono, con documento obligatorio. */
export type TravelerForm = {
  firstName: string;
  lastName: string;
  documentType: string;
  documentId: string;
};

export const initialTraveler: TravelerForm = {
  firstName: "",
  lastName: "",
  documentType: "DNI",
  documentId: ""
};

export function validateTraveler(traveler: TravelerForm): Partial<Record<keyof TravelerForm, string>> {
  const errors: Partial<Record<keyof TravelerForm, string>> = {};
  if (traveler.firstName.trim().length < 2) errors.firstName = "Ingresa el nombre del pasajero.";
  if (traveler.lastName.trim().length < 2) errors.lastName = "Ingresa el apellido del pasajero.";
  if (!traveler.documentType) errors.documentType = "Selecciona el tipo de documento.";
  const documentError = passengerDocumentError(traveler.documentType, traveler.documentId, false);
  if (documentError) errors.documentId = documentError;
  return errors;
}

export function buildTravelerPayload(traveler: TravelerForm) {
  return {
    firstName: traveler.firstName.trim(),
    lastName: traveler.lastName.trim(),
    documentType: traveler.documentType,
    documentId: traveler.documentId.trim()
  };
}

export function TravelerFields({
  index,
  traveler,
  fieldErrors,
  disabled,
  onChange
}: {
  index: number;
  traveler: TravelerForm;
  fieldErrors: Partial<Record<keyof TravelerForm, string>>;
  disabled?: boolean;
  onChange: (field: keyof TravelerForm, value: string) => void;
}) {
  const id = (field: keyof TravelerForm) => `traveler-${index}-${field}`;
  return (
    <div className="traveler-fields">
      <p className="traveler-title">Pasajero {index + 2}</p>
      <div className="checkout-fields">
        <label>
          Nombre
          <input
            id={id("firstName")}
            value={traveler.firstName}
            onChange={(event) => onChange("firstName", event.target.value)}
            disabled={disabled}
            aria-invalid={Boolean(fieldErrors.firstName)}
            aria-describedby={fieldErrors.firstName ? `${id("firstName")}-error` : undefined}
            required
          />
          {fieldErrors.firstName ? <span className="field-error" id={`${id("firstName")}-error`}>{fieldErrors.firstName}</span> : null}
        </label>
        <label>
          Apellido
          <input
            id={id("lastName")}
            value={traveler.lastName}
            onChange={(event) => onChange("lastName", event.target.value)}
            disabled={disabled}
            aria-invalid={Boolean(fieldErrors.lastName)}
            aria-describedby={fieldErrors.lastName ? `${id("lastName")}-error` : undefined}
            required
          />
          {fieldErrors.lastName ? <span className="field-error" id={`${id("lastName")}-error`}>{fieldErrors.lastName}</span> : null}
        </label>
        <label>
          Tipo de documento
          <select
            id={id("documentType")}
            value={traveler.documentType}
            onChange={(event) => onChange("documentType", event.target.value)}
            disabled={disabled}
            aria-invalid={Boolean(fieldErrors.documentType)}
            aria-describedby={fieldErrors.documentType ? `${id("documentType")}-error` : undefined}
            required
          >
            <option value="DNI">DNI</option>
            <option value="Pasaporte">Pasaporte</option>
            <option value="Cedula">Cedula</option>
          </select>
          {fieldErrors.documentType ? <span className="field-error" id={`${id("documentType")}-error`}>{fieldErrors.documentType}</span> : null}
        </label>
        <label>
          Documento
          <input
            id={id("documentId")}
            inputMode={traveler.documentType === "DNI" ? "numeric" : "text"}
            value={traveler.documentId}
            onChange={(event) => onChange("documentId", event.target.value)}
            disabled={disabled}
            aria-invalid={Boolean(fieldErrors.documentId)}
            aria-describedby={fieldErrors.documentId ? `${id("documentId")}-error` : undefined}
            required
          />
          {fieldErrors.documentId ? <span className="field-error" id={`${id("documentId")}-error`}>{fieldErrors.documentId}</span> : null}
        </label>
      </div>
    </div>
  );
}

type PassengerFieldsProps = {
  passenger: PassengerForm;
  fieldErrors: PassengerFieldErrors;
  disabled?: boolean;
  groupContact?: boolean;
  optionalIdentity?: boolean;
  /** El ida y vuelta no pide documento: el campo queda visible pero sin `required`. */
  optionalDocument?: boolean;
  onChange: (field: keyof PassengerForm, value: string) => void;
};

/** Los campos del pasajero. El combobox de nacionalidad maneja su propia búsqueda. */
export function PassengerFields({ passenger, fieldErrors, disabled = false, groupContact = false, optionalIdentity = false, optionalDocument = false, onChange }: PassengerFieldsProps) {
  const [nationalitySearch, setNationalitySearch] = useState("");
  const [isNationalityListOpen, setIsNationalityListOpen] = useState(false);
  const nationalityOptions = useMemo(() => getNationalityOptions(), []);
  const filteredNationalityOptions = useMemo(
    () => filterNationalityOptions(nationalitySearch).slice(0, 12),
    [nationalitySearch]
  );

  function selectNationality(value: string) {
    onChange("nationality", value);
    setNationalitySearch(value);
    setIsNationalityListOpen(false);
  }

  function handleNationalityChange(event: ChangeEvent<HTMLInputElement>) {
    const nextValue = event.target.value;
    const exactMatch = nationalityOptions.find(
      (option) => normalizeSearchValue(option) === normalizeSearchValue(nextValue)
    );

    setNationalitySearch(nextValue);
    onChange("nationality", exactMatch ?? "");
    setIsNationalityListOpen(true);
  }

  function handleNationalityKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      setIsNationalityListOpen(false);
      return;
    }

    if (event.key === "Enter" && isNationalityListOpen && filteredNationalityOptions[0]) {
      event.preventDefault();
      selectNationality(filteredNationalityOptions[0]);
    }
  }

  return (
    <div className="checkout-fields">
      <label>
        {groupContact ? "Referente del grupo" : "Nombre"}
        <input
          name="firstName"
          maxLength={groupContact ? 120 : undefined}
          autoComplete={groupContact ? "name" : "given-name"}
          value={passenger.firstName}
          onChange={(event) => onChange("firstName", event.target.value)}
          disabled={disabled}
          aria-invalid={Boolean(fieldErrors.firstName)}
          aria-describedby={fieldErrors.firstName ? "firstName-error" : undefined}
          required
        />
        {fieldErrors.firstName ? (
          <span className="field-error" id="firstName-error">
            {fieldErrors.firstName}
          </span>
        ) : null}
      </label>
      {!groupContact && <label>
        Apellido
        <input
          name="lastName"
          autoComplete="family-name"
          value={passenger.lastName}
          onChange={(event) => onChange("lastName", event.target.value)}
          disabled={disabled}
          aria-invalid={Boolean(fieldErrors.lastName)}
          aria-describedby={fieldErrors.lastName ? "lastName-error" : undefined}
          required
        />
        {fieldErrors.lastName ? (
          <span className="field-error" id="lastName-error">
            {fieldErrors.lastName}
          </span>
        ) : null}
      </label>}
      <PassengerEmailField value={passenger.email} optional={optionalIdentity} disabled={disabled}
        error={fieldErrors.email} onChange={value => onChange("email", value)} />
      <PassengerPhoneFields label={groupContact ? "Teléfono de contacto" : undefined} passenger={passenger} fieldErrors={fieldErrors} disabled={disabled} onChange={onChange} />
      <label>
        Tipo de documento
        <select
          name="documentType"
          value={passenger.documentType}
          onChange={(event) => onChange("documentType", event.target.value)}
          disabled={disabled}
          aria-invalid={Boolean(fieldErrors.documentType)}
          aria-describedby={fieldErrors.documentType ? "documentType-error" : undefined}
          required
        >
          <option value="DNI">DNI</option>
          <option value="Pasaporte">Pasaporte</option>
          <option value="Cedula">Cedula</option>
        </select>
        {fieldErrors.documentType ? (
          <span className="field-error" id="documentType-error">
            {fieldErrors.documentType}
          </span>
        ) : null}
      </label>
      <label>
        Documento{optionalDocument ? " (opcional)" : ""}
        <input
          name="documentId"
          inputMode={passenger.documentType === "DNI" ? "numeric" : "text"}
          autoComplete="off"
          value={passenger.documentId}
          onChange={(event) => onChange("documentId", event.target.value)}
          disabled={disabled}
          aria-invalid={Boolean(fieldErrors.documentId)}
          aria-describedby={fieldErrors.documentId ? "documentId-error" : undefined}
          required={!optionalDocument}
        />
        {fieldErrors.documentId ? (
          <span className="field-error" id="documentId-error">
            {fieldErrors.documentId}
          </span>
        ) : null}
      </label>
      <label>
        {/* Nunca fue obligatoria (ni acá ni en el servidor); ahora el campo lo dice (19-nov). */}
        Nacionalidad (opcional)
        <div className="nationality-combobox">
          <input
            name="nationality"
            autoComplete="off"
            value={isNationalityListOpen ? nationalitySearch : passenger.nationality}
            onChange={handleNationalityChange}
            onFocus={() => {
              setNationalitySearch(passenger.nationality);
              setIsNationalityListOpen(true);
            }}
            onKeyDown={handleNationalityKeyDown}
            onBlur={() => {
              window.setTimeout(() => {
                setNationalitySearch(passenger.nationality);
                setIsNationalityListOpen(false);
              }, 120);
            }}
            disabled={disabled}
            placeholder="Buscar nacionalidad"
            role="combobox"
            aria-expanded={isNationalityListOpen}
            aria-controls="nationality-options"
          />
          {isNationalityListOpen ? (
            <div className="nationality-options" id="nationality-options" role="listbox">
              {filteredNationalityOptions.length > 0 ? (
                filteredNationalityOptions.map((option) => (
                  <button
                    className="nationality-option"
                    type="button"
                    role="option"
                    aria-selected={option === passenger.nationality}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => selectNationality(option)}
                    key={option}
                  >
                    {option}
                  </button>
                ))
              ) : (
                <span className="nationality-empty">Sin resultados</span>
              )}
            </div>
          ) : null}
        </div>
      </label>
    </div>
  );
}

const quantityIcons = {
  full: <><circle cx="12" cy="7" r="3.5" /><path d="M4.5 21v-2a7.5 7.5 0 0 1 15 0v2" /></>,
  half: <><circle cx="12" cy="5.5" r="2.5" /><path d="m5 9 4 3h6l4-3m-9 3v4l-2 5m6-9v4l2 5" /></>,
  free: <><circle cx="12" cy="12.5" r="8.5" /><path d="M10 4.3c0 3.1 4.5 4 4.5 1.1M8.5 12h.1m6.8 0h.1M9 16q3 3 6 0" /></>,
  sports: <><circle cx="5.5" cy="16.5" r="4" /><circle cx="18.5" cy="16.5" r="4" /><path d="m5.5 16.5 4-8 4 8h-8l9-7m4 7-4-12H12M7 8.5h4" /></>
};

type QuantityPickerProps = {
  icon: keyof typeof quantityIcons;
  label: string;
  value: number;
  id?: string;
  error?: string;
  min?: number;
  max?: number;
  disabled?: boolean;
  help?: string;
  onChange: (value: number) => void;
};

/** Selector − n + de cantidad, el mismo en los dos checkouts. */
export function QuantityPicker({ icon, label, value, id, error, min = 1, max, disabled = false, help, onChange }: QuantityPickerProps) {
  const errorId = error && id ? `${id}-error` : undefined;
  return (
    <div className="quantity-field">
      <span className="quantity-label">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
          {quantityIcons[icon]}
        </svg>
        {label}
      </span>
      <span
        id={id}
        className="quantity-picker"
        role="group"
        aria-label={label}
        aria-invalid={error ? true : undefined}
        aria-describedby={errorId}
        tabIndex={error ? -1 : undefined}
      >
        <button
          className="quantity-button"
          type="button"
          onClick={() => onChange(Math.max(min, value - 1))}
          disabled={disabled || value <= min}
          aria-label="Restar uno"
        >
          −
        </button>
        <strong aria-live="polite">{value}</strong>
        <button
          className="quantity-button"
          type="button"
          onClick={() => onChange(max === undefined ? value + 1 : Math.min(max, value + 1))}
          disabled={disabled || (max !== undefined && value >= max)}
          aria-label="Sumar uno"
        >
          +
        </button>
      </span>
      {error ? <small className="field-error" id={errorId}>{error}</small> : null}
      {help ? <small className="quantity-help">{help}</small> : null}
    </div>
  );
}

type PassengerPhoneFieldsProps = Pick<PassengerFieldsProps, "fieldErrors" | "disabled" | "onChange"> & {
  passenger: Pick<PassengerForm, "phone" | "phoneCountryCode">;
  optional?: boolean;
  label?: string;
};

export function PassengerPhoneFields({ label, passenger, fieldErrors, disabled, onChange, optional = false }: PassengerPhoneFieldsProps) {
  return (
    <div className="phone-field-row">
      <PhoneCountryPicker value={passenger.phoneCountryCode} onChange={value => {
        const complete = internationalPhoneInput(passenger.phone);
        const number = complete && normalizePassengerPhone(complete);
        const prefix = number && dialCodeForInternationalPhone(number);
        if (prefix && number) onChange("phone", number.slice(prefix.length));
        onChange("phoneCountryCode", value);
      }} disabled={disabled} required={(!optional || Boolean(passenger.phone.trim())) && !internationalPhoneInput(passenger.phone)}
        error={fieldErrors.phoneCountryCode} />
      <label>
        {label ?? (optional ? "Teléfono (opcional)" : "Telefono")}
        <input
          name="phone"
          type="tel"
          inputMode="tel"
          autoComplete="tel-national"
          value={passenger.phone}
          onChange={(event) => {
            const value = event.target.value;
            onChange("phone", value);
            const complete = internationalPhoneInput(value);
            const code = complete ? dialCodeForInternationalPhone(normalizePassengerPhone(complete) ?? "") : "";
            if (code && code !== passenger.phoneCountryCode) onChange("phoneCountryCode", code);
          }}
          disabled={disabled}
          aria-invalid={Boolean(fieldErrors.phone)}
          aria-describedby={fieldErrors.phone ? "phone-error" : undefined}
          required={!optional}
        />
        {fieldErrors.phone ? (
          <span className="field-error" id="phone-error">
            {fieldErrors.phone}
          </span>
        ) : null}
      </label>
    </div>
  );
}
