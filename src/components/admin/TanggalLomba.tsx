"use client";

import { FieldDescription, FieldLabel, useField } from "@payloadcms/ui";
import type { TextFieldClientProps, Validate } from "payload";
import { useCallback } from "react";

export default function TanggalLomba({ field, path: fieldPath, readOnly, validate }: TextFieldClientProps) {
  const { name, required, maxLength } = field;
  const validateDate = useCallback<Validate>(
    (value, options) => validate?.(value, { ...options, name, required, maxLength, type: "text" }) ?? true,
    [name, required, maxLength, validate],
  );
  const { disabled, errorMessage, path, setValue, showError, value } = useField<string>({
    potentiallyStalePath: fieldPath,
    validate: validateDate,
  });
  const id = `field-${path.replace(/\./g, "__")}`;
  const description = field.admin?.description;
  const error = showError && errorMessage;

  return (
    <div className={`field-type text${showError ? " error" : ""}`}>
      <FieldLabel htmlFor={id} label={field.label} required={field.required} />
      <div className="field-type__wrap">
        <input
          id={id}
          name={path}
          type={name === "applicationDeadline" ? "datetime-local" : "date"}
          step={name === "applicationDeadline" ? 60 : undefined}
          value={value ?? ""}
          onChange={(event) => setValue(event.currentTarget.value)}
          disabled={disabled || readOnly}
          required={field.required}
          aria-invalid={showError || undefined}
          aria-describedby={[description && `${id}-description`, error && `${id}-error`].filter(Boolean).join(" ") || undefined}
        />
        {description && <div id={`${id}-description`}><FieldDescription description={description} path={path} /></div>}
        {error && <p id={`${id}-error`} role="alert">{errorMessage}</p>}
      </div>
    </div>
  );
}
