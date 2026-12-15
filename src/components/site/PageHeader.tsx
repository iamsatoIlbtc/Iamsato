import type { ReactNode } from "react";
import { FactoryStage } from "./factory/FactoryStage";

/**
 * Working pages get a compact heading so the work is on the first screen. Story pages opt in to the
 * illustrated banner with `scene`.
 */
export function PageHeader({
  title,
  lede,
  scene = false,
  children,
}: {
  title: string;
  lede: string;
  /** Decorative WebGL banner behind the heading. */
  scene?: boolean;
  children?: ReactNode;
}) {
  return (
    <header className={scene ? "page-head page-head--scene" : "page-head"}>
      {scene ? <FactoryStage variant="strip" seed={title} /> : null}
      <h1 className={scene ? "display-2" : "heading-1"}>{title}</h1>
      <p className={scene ? "lede body-lg" : "lede body"}>{lede}</p>
      {children}
    </header>
  );
}
