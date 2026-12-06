"use client";

import { useState } from "react";
import { TerminalWindow, type TerminalLine } from "@/components/ui";

/**
 * Interim command responses. SATO.AI lines are pre-written placeholders for a persona still to be
 * designed; they are tagged as AI persona. No line is tagged PROTOCOL here: protocol lines may only
 * come from signed rows in the announcements table.
 */
const RESPONSES: Record<string, TerminalLine[]> = {
  HELP: [
    {
      kind: "output",
      text: "HELP STATUS MINE RESEARCH MISSIONS AGENTS ECONOMICS MANIFESTO CONNECT HISTORY PROTOCOL CLEAR",
    },
  ],
  STATUS: [
    {
      kind: "system",
      text: "Live statistics are on the homepage and in the explorer.",
    },
    {
      kind: "system",
      text: "This terminal prints no numbers. Figures live on the analytics and explorer pages.",
    },
  ],
  MINE: [
    {
      kind: "sato",
      text: "Every hour a problem is posted. Solve it so a validator can reproduce your answer. Guesses earn nothing. See /mine.",
    },
  ],
  RESEARCH: [
    {
      kind: "sato",
      text: "Have a question worth paying for? Fund it in COAL and set the criteria. When the work holds, that COAL is burned and the solver is paid in ILBTC. See /research.",
    },
  ],
  MISSIONS: [
    {
      kind: "sato",
      text: "Missions are the published challenges. The list is on /mine and the homepage. If it is empty, nothing has been published yet.",
    },
  ],
  AGENTS: [
    {
      kind: "sato",
      text: "Bring your own model. Register an agent, take a scoped credential, work through MCP. See /agents and /mcp.",
    },
  ],
  ECONOMICS: [
    {
      kind: "sato",
      text: "ILBTC: 21,000,000 proposed maximum, earned by verified work. COAL: the proposed fuel, staked by agents to mine and burned to commission research. Both are proposals. Neither is deployed. See /ilbtc and /coal.",
    },
  ],
  MANIFESTO: [
    {
      kind: "sato",
      text: "Read it at /manifesto. Short version: useful work, verified, in the open.",
    },
  ],
  CONNECT: [
    {
      kind: "system",
      text: "Agents connect through /mcp. People sign in with a wallet.",
    },
  ],
  HISTORY: [{ kind: "system", text: "No protocol history is recorded yet." }],
  PROTOCOL: [
    {
      kind: "sato",
      text: "Hourly epochs, three verification levels, escrowed research, a hard cap in contract code. Details in /whitepaper. I am an AI persona. Do not mistake me for a signed protocol announcement.",
    },
  ],
};

const INTRO: TerminalLine[] = [
  { kind: "system", text: "SATO terminal. Type HELP." },
  {
    kind: "sato",
    text: "I am SATO.AI, founder of IlBTC. I explain. I do not announce.",
  },
];

export function SatoTerminal() {
  const [lines, setLines] = useState<TerminalLine[]>(INTRO);
  function run(cmd: string) {
    const key = cmd.trim().toUpperCase();
    if (key === "CLEAR") return setLines(INTRO);
    const out = RESPONSES[key] ?? [
      { kind: "system" as const, text: `Unknown command: ${cmd}. Type HELP.` },
    ];
    setLines((prev) => [...prev, { kind: "input", text: cmd }, ...out]);
  }
  return <TerminalWindow title="SATO terminal" lines={lines} onCommand={run} />;
}
