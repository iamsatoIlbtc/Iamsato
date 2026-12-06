import Link from "next/link";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cx } from "@/lib/cx";

type Variant = "primary" | "secondary" | "terminal" | "ghost";
type Size = "sm" | "md" | "lg";

type Common = {
  variant?: Variant;
  size?: Size;
  className?: string;
  children: ReactNode;
};

export function Button(
  props: Common &
    (
      | ({ href: string; disabled?: false } & { type?: never })
      | ({ href?: undefined } & ButtonHTMLAttributes<HTMLButtonElement>)
    ),
) {
  const { variant = "primary", size = "md", className, children } = props;
  const cls = cx(
    "ilb-btn",
    `ilb-btn--${variant}`,
    `ilb-btn--${size}`,
    className,
  );
  const prefix =
    variant === "terminal" ? <span aria-hidden="true">&gt;</span> : null;

  if ("href" in props && props.href) {
    const href = props.href;
    const external = /^https?:\/\//.test(href);
    if (external) {
      return (
        <a
          className={cls}
          href={href}
          target="_blank"
          rel="noopener noreferrer"
        >
          {prefix}
          {children}
        </a>
      );
    }
    return (
      <Link className={cls} href={href}>
        {prefix}
        {children}
      </Link>
    );
  }

  const {
    variant: _v,
    size: _s,
    className: _c,
    children: _ch,
    href: _h,
    type,
    ...rest
  } = props as Common &
    ButtonHTMLAttributes<HTMLButtonElement> & { href?: undefined };
  void _v;
  void _s;
  void _c;
  void _ch;
  void _h;
  return (
    <button className={cls} type={type ?? "button"} {...rest}>
      {prefix}
      {children}
    </button>
  );
}
