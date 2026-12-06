import type { ReactNode } from "react";
import { FactoryStage } from "./factory/FactoryStage";

export function PageHeader({
  index,
  title,
  lede,
  scene = true,
  children,
}: {
  /** e.g. "03 / THE MINE" */
  index: string;
  title: string;
  lede: string;
  /** Decorative WebGL strip behind the heading. Off for the paper-theme reading pages. */
  scene?: boolean;
  children?: ReactNode;
}) {
  return (
    <header className={scene ? "page-head page-head--scene" : "page-head"}>
      {scene ? <FactoryStage variant="strip" seed={title} /> : null}
      <p className="label">PAGE {index}</p>
      <h1 className="display-2">{title}</h1>
      <p className="lede body-lg">{lede}</p>
      {children}
    </header>
  );
}
