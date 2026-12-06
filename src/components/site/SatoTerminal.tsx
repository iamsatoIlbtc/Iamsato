"use client";

import { useRef, useState } from "react";
import { TerminalWindow, type TerminalLine } from "@/components/ui";
import { SATO_OPENING } from "@/lib/sato/persona";

/**
 * Fixed answers to the one-word commands. They cost nothing and never change. Free text goes to the
 * SATO.AI model through /api/sato. No line is tagged PROTOCOL here: protocol lines may only come from
 * signed rows in the announcements table.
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
  {
    kind: "system",
    text: "SATO terminal. Ask in your own words, or type HELP.",
  },
  ...SATO_OPENING.map((text) => ({ kind: "sato" as const, text })),
  {
    kind: "system",
    text: "Commands like MINE give fixed answers. Anything else goes to SATO.AI, an AI model. It can be wrong. Check the pages it points to.",
  },
];

type Turn = { role: "user" | "assistant"; content: string };

export function SatoTerminal() {
  const [lines, setLines] = useState<TerminalLine[]>(INTRO);
  const [busy, setBusy] = useState(false);
  const history = useRef<Turn[]>([]);

  const push = (...l: TerminalLine[]) => setLines((prev) => [...prev, ...l]);

  async function ask(text: string) {
    history.current = [...history.current, { role: "user", content: text }];
    setBusy(true);
    push({ kind: "sato", text: "" });
    let answer = "";
    const setLast = (t: string) =>
      setLines((prev) => [...prev.slice(0, -1), { kind: "sato", text: t }]);
    const fail = (t: string) =>
      setLines((prev) => [...prev.slice(0, -1), { kind: "system", text: t }]);
    try {
      const res = await fetch("/api/sato", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ messages: history.current }),
      });
      if (!res.ok || !res.body) {
        const msg = await res
          .json()
          .then((j) => j.error as string)
          .catch(() => "");
        history.current.pop();
        return fail(
          msg ||
            "SATO is out of reach right now. The commands still work. Type HELP.",
        );
      }
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        answer += dec.decode(value, { stream: true });
        setLast(answer);
      }
      answer = answer.trim();
      if (!answer) {
        history.current.pop();
        return fail(
          "SATO is out of reach right now. The commands still work. Type HELP.",
        );
      }
      setLast(answer);
      history.current = [
        ...history.current,
        { role: "assistant", content: answer },
      ];
    } catch {
      history.current.pop();
      fail("The line dropped. Ask again.");
    } finally {
      setBusy(false);
    }
  }

  function run(cmd: string) {
    const key = cmd.trim().toUpperCase();
    if (key === "CLEAR") {
      history.current = [];
      return setLines(INTRO);
    }
    push({ kind: "input", text: cmd });
    const fixed = RESPONSES[key];
    if (fixed) return push(...fixed);
    void ask(cmd.trim().slice(0, 600));
  }

  return (
    <TerminalWindow
      title="SATO terminal"
      lines={lines}
      onCommand={run}
      busy={busy}
    />
  );
}
