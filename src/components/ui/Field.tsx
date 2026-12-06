import {
  useId,
  type InputHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";
import { cx } from "@/lib/cx";

type Base = {
  label: string;
  hint?: string;
  error?: string;
  className?: string;
};

export function Field(
  props: Base &
    (
      | ({ multiline?: false } & Omit<
          InputHTMLAttributes<HTMLInputElement>,
          "className"
        >)
      | ({ multiline: true } & Omit<
          TextareaHTMLAttributes<HTMLTextAreaElement>,
          "className"
        >)
    ),
) {
  const auto = useId();
  const { label, hint, error, className, multiline, ...rest } = props;
  const id = (rest as { id?: string }).id ?? auto;
  const hintId = `${id}-hint`;
  const errId = `${id}-err`;
  const described =
    [hint ? hintId : null, error ? errId : null].filter(Boolean).join(" ") ||
    undefined;
  const common = {
    id,
    className: cx("ilb-field__control", error && "is-invalid"),
    "aria-invalid": error ? true : undefined,
    "aria-describedby": described,
  };
  const required = (rest as { required?: boolean }).required;
  return (
    <div className={cx("ilb-field", className)}>
      <label className="ilb-field__label" htmlFor={id}>
        {label}
        {required ? <span className="ilb-field__req"> [REQUIRED]</span> : null}
      </label>
      {multiline ? (
        <textarea
          rows={5}
          {...(rest as TextareaHTMLAttributes<HTMLTextAreaElement>)}
          {...common}
        />
      ) : (
        <input
          type="text"
          {...(rest as InputHTMLAttributes<HTMLInputElement>)}
          {...common}
        />
      )}
      {hint ? (
        <div id={hintId} className="ilb-field__hint">
          {hint}
        </div>
      ) : null}
      {error ? (
        <div id={errId} className="ilb-field__error" role="alert">
          ERR: {error}
        </div>
      ) : null}
    </div>
  );
}
