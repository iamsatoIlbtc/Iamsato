"use client";

export function PrintButton({ label = "Print or save as PDF" }) {
  return (
    <button
      type="button"
      className="ilb-btn ilb-btn--secondary ilb-btn--md"
      onClick={() => window.print()}
    >
      {label}
    </button>
  );
}
