"use client";

import { useId, useState, type FormEvent } from "react";
import { cx } from "@/lib/cx";

export type TerminalLine = {
  kind?: "input" | "output" | "system" | "sato" | "protocol";
  text: string;
};

const LINE_TAG: Record<string, string> = {
  sato: "SATO.AI · AI PERSONA",
  protocol: "PROTOCOL · SIGNED",
};

export function TerminalWindow({
  title = "SATO terminal",
  prompt = "sato@ilbtc:~$",
  lines,
  onCommand,
  busy = false,
  className,
}: {
  title?: string;
  prompt?: string;
  lines: TerminalLine[];
  onCommand?: (command: string) => void;
  /** Disable input while a reply is arriving. */
  busy?: boolean;
  className?: string;
}) {
  const id = useId();
  const [val, setVal] = useState("");

  function submit(e: FormEvent) {
    e.preventDefault();
    const v = val.trim();
    if (!v || busy) return;
    setVal("");
    onCommand?.(v);
  }

  return (
    <div className={cx("ilb-term", className)}>
      <div className="ilb-term__bar">
        <span>{title}</span>
        <span>SATO.AI is an AI · not a signed announcement</span>
      </div>
      <div
        className="ilb-term__screen"
        role="log"
        aria-live="polite"
        aria-label="Terminal output"
        tabIndex={0}
      >
        {lines.map((l, i) => {
          const kind = l.kind ?? "output";
          return (
            <p key={i} className={cx("ilb-ln", `ilb-ln--${kind}`)}>
              {kind === "input" ? (
                <span className="ilb-ln__prompt">{prompt}</span>
              ) : null}
              {kind === "system" ? (
                <span className="ilb-ln__prompt">#</span>
              ) : null}
              {LINE_TAG[kind] ? (
                <span className="ilb-ln__tag">[{LINE_TAG[kind]}]</span>
              ) : null}
              {l.text}
            </p>
          );
        })}
      </div>
      {onCommand ? (
        <form className="ilb-term__form" onSubmit={submit}>
          <label className="ilb-vh" htmlFor={id}>
            Terminal command
          </label>
          <span className="ilb-ln__prompt" aria-hidden="true">
            {prompt}
          </span>
          <input
            id={id}
            className="ilb-term__input"
            value={val}
            autoComplete="off"
            spellCheck={false}
            readOnly={busy}
            aria-busy={busy}
            placeholder={busy ? "SATO is answering" : undefined}
            onChange={(e) => setVal(e.target.value)}
          />
        </form>
      ) : null}
    </div>
  );
}
