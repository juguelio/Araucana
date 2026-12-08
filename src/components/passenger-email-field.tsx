"use client";

import { useState } from "react";
import { emailFormatError, isPassengerEmailValid } from "@/lib/booking/passenger-email";

type Props = {
  value: string;
  onChange: (value: string) => void;
  optional: boolean;
  disabled?: boolean;
  error?: string;
};

export function PassengerEmailField({ value, onChange, optional, disabled, error }: Props) {
  const [touched, setTouched] = useState(false);
  const valid = isPassengerEmailValid(value, optional);
  const message = (touched || error) && !valid
    ? error || emailFormatError
    : undefined;

  return (
    <label>
      Email{optional ? " (opcional)" : ""}
      <input
        name="email"
        type="email"
        autoComplete="email"
        value={value}
        ref={input => { input?.setCustomValidity(valid ? "" : emailFormatError); }}
        onChange={event => onChange(event.currentTarget.value)}
        onBlur={() => setTouched(true)}
        onInvalid={() => setTouched(true)}
        disabled={disabled}
        aria-invalid={Boolean(message)}
        aria-describedby={message ? "email-error" : undefined}
        required={!optional}
      />
      {message ? <span className="field-error" id="email-error">{message}</span> : null}
    </label>
  );
}
