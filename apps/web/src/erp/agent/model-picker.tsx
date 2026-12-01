"use client";

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, Cpu, Gauge } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { InputGroupButton } from "@/components/ui/input-group";

export type AgentEffort = "low" | "medium" | "high";
type ChoosableModel = { id: string; label: string; provider: string; isDefault: boolean };

const EFFORTS: { value: AgentEffort; label: string; hint: string }[] = [
  { value: "low", label: "Low", hint: "Fastest, for simple lookups" },
  { value: "medium", label: "Medium", hint: "Balanced (default)" },
  { value: "high", label: "High", hint: "Thinks longer, for analysis" },
];

/** Per-device memory of the last choice; the page works without it (private windows, blocked storage). */
function stored(key: string) {
  try {
    return window.localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}
function store(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Not remembered; the choice still applies to this session.
  }
}

/** The latest choice, read when each chat request is built (including approval continuations). */
let current: { model?: string; effort: AgentEffort } = { effort: "medium" };
export const chosenRequest = () => current;

/**
 * The chat's model and effort choice. Models come from /api/agent/status: only those switched on,
 * allowed in Agent settings and with a tested provider key. An empty model id means the default.
 */
export function useModelChoice() {
  const status = useQuery({
    queryKey: ["agent", "status"],
    queryFn: async () => (await (await fetch("/api/agent/status", { cache: "no-store" })).json()) as { models?: ChoosableModel[] },
    staleTime: 60_000,
  });
  const models = status.data?.models ?? [];
  const [picked, setPicked] = useState(() => stored("crossy-agent-model"));
  const [effort, setEffortState] = useState<AgentEffort>(() => {
    const saved = stored("crossy-agent-effort");
    return saved === "low" || saved === "high" ? saved : "medium";
  });
  // A remembered model that was switched off since falls back to the default.
  const model = models.find((m) => m.id === picked) ?? models.find((m) => m.isDefault) ?? models[0];
  const sendModel = model && !model.isDefault ? model.id : undefined;
  useEffect(() => {
    current = { ...(sendModel ? { model: sendModel } : {}), effort };
  }, [sendModel, effort]);
  return {
    models,
    model,
    effort,
    setModel: (id: string) => {
      setPicked(id);
      store("crossy-agent-model", id);
    },
    setEffort: (value: AgentEffort) => {
      setEffortState(value);
      store("crossy-agent-effort", value);
    },
  };
}

export function ModelPicker({ choice, disabled }: { choice: ReturnType<typeof useModelChoice>; disabled?: boolean }) {
  const { models, model, effort, setModel, setEffort } = choice;
  const effortLabel = EFFORTS.find((e) => e.value === effort)?.label ?? "Medium";
  return (
    <>
      {models.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger render={<InputGroupButton variant="ghost" size="xs" disabled={disabled} aria-label={`Model: ${model?.label ?? "default"}`} />}>
            <Cpu aria-hidden /> <span className="max-w-32 truncate">{model?.label ?? "Default model"}</span> <ChevronDown aria-hidden className="opacity-60" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="min-w-56">
            <DropdownMenuGroup>
              <DropdownMenuLabel>Model</DropdownMenuLabel>
              <DropdownMenuRadioGroup value={model?.id ?? ""} onValueChange={(v) => setModel(String(v))}>
                {models.map((m) => (
                  <DropdownMenuRadioItem key={m.id} value={m.id} closeOnClick>
                    <span className="flex flex-col">
                      <span>{m.label}{m.isDefault ? " · default" : ""}</span>
                      <span className="text-xs text-muted-foreground">{m.provider === "anthropic" ? "Anthropic" : "OpenAI"}</span>
                    </span>
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger render={<InputGroupButton variant="ghost" size="xs" disabled={disabled} aria-label={`Effort: ${effortLabel}`} />}>
          <Gauge aria-hidden /> {effortLabel} <ChevronDown aria-hidden className="opacity-60" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="min-w-56">
          <DropdownMenuGroup>
            <DropdownMenuLabel>Effort</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={effort} onValueChange={(v) => setEffort(v as AgentEffort)}>
              {EFFORTS.map((e) => (
                <DropdownMenuRadioItem key={e.value} value={e.value} closeOnClick>
                  <span className="flex flex-col">
                    <span>{e.label}</span>
                    <span className="text-xs text-muted-foreground">{e.hint}</span>
                  </span>
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}
