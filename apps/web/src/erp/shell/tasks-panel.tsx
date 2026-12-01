"use client";

import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, useContext, useState, type ReactNode } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { TextInput } from "../kit/fields";
import { today } from "../lib/format";
import { SETUP_TASKS, type TaskPreferences } from "../lib/tasks";

type Tab = "setup" | "ongoing";
const TaskContext = createContext<(tab?: Tab) => void>(() => {});
export const useTasksPanel = () => useContext(TaskContext);

export function TasksProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>("setup");
  function show(next: Tab = "setup") {
    setTab(next);
    setOpen(true);
  }
  return (
    <TaskContext.Provider value={show}>
      {children}
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="right" className="overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-[360px]">
          <SheetHeader>
            <SheetTitle>Tasks</SheetTitle>
            <SheetDescription>Your setup checklist and reminders.</SheetDescription>
          </SheetHeader>
          <TaskLists tab={tab} setTab={setTab} close={() => setOpen(false)} />
        </SheetContent>
      </Sheet>
    </TaskContext.Provider>
  );
}

const key = ["preferences", "tasks"] as const;
async function taskRequest(action?: Record<string, unknown>): Promise<TaskPreferences> {
  const response = await fetch("/api/preferences", action ? {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ taskAction: action }),
  } : { cache: "no-store" });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Tasks could not be loaded");
  return result;
}

function TaskLists({ tab, setTab, close }: { tab: Tab; setTab: (tab: Tab) => void; close: () => void }) {
  const client = useQueryClient();
  const query = useQuery({ queryKey: key, queryFn: () => taskRequest() });
  const mutation = useMutation({
    mutationFn: (action: Record<string, unknown>) => taskRequest(action),
    onSuccess: (data) => client.setQueryData(key, data),
  });
  const [title, setTitle] = useState("");
  const [due, setDue] = useState("");
  if (query.isPending) return <p className="px-4 text-sm text-muted-foreground">Loading tasks…</p>;
  if (query.isError) return <div className="px-4 text-sm" role="alert">{query.error.message} <Button size="sm" variant="ghost" onClick={() => void query.refetch()}>Retry</Button></div>;

  const completedSetup = query.data.completedSetup ?? [];
  const tasks = [...(query.data.personalTasks ?? [])].sort((a, b) => Number(a.completed) - Number(b.completed) ||
    (a.due || "9999").localeCompare(b.due || "9999"));
  return (
    <Tabs value={tab} onValueChange={(value) => setTab(value as Tab)} className="gap-4 px-4 pb-4">
      <TabsList className="grid w-full grid-cols-2">
        <TabsTrigger value="setup">Setup tasks</TabsTrigger>
        <TabsTrigger value="ongoing">Ongoing tasks</TabsTrigger>
      </TabsList>
      {mutation.isError && <p className="text-sm text-destructive" role="alert">{mutation.error.message}</p>}
      <TabsContent value="setup" className="space-y-3">
        <label className="block text-xs text-muted-foreground">{completedSetup.length} of {SETUP_TASKS.length} complete
          <progress className="mt-1 block h-2 w-full accent-primary" max={SETUP_TASKS.length} value={completedSetup.length} />
        </label>
        {SETUP_TASKS.map((task) => (
          <div key={task.id} className="flex items-center gap-3 rounded-lg border p-3">
            <input type="checkbox" aria-label={`Complete ${task.title}`} checked={completedSetup.includes(task.id)} disabled={mutation.isPending}
              onChange={(event) => mutation.mutate({ type: "setup", id: task.id, completed: event.target.checked })} className="size-4 accent-primary" />
            <Link href={task.href} onClick={close} className="text-sm font-medium hover:underline">{task.title}</Link>
          </div>
        ))}
      </TabsContent>
      <TabsContent value="ongoing" className="space-y-3">
        <form className="grid gap-2 rounded-lg border p-3" onSubmit={(event) => {
          event.preventDefault();
          mutation.mutate({ type: "add", title, due }, { onSuccess: () => { setTitle(""); setDue(""); } });
        }}>
          <TextInput label="Task" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={160} required />
          <TextInput label="Due date" type="date" value={due} onChange={(event) => setDue(event.target.value)} />
          <Button type="submit" size="sm" disabled={mutation.isPending || !title.trim()} className="justify-self-start">Add task</Button>
        </form>
        {tasks.map((task) => (
          <div key={task.id} className="flex items-center gap-3 rounded-lg border p-3">
            <input type="checkbox" aria-label={`Complete ${task.title}`} checked={task.completed} disabled={mutation.isPending}
              onChange={(event) => mutation.mutate({ type: "complete", id: task.id, completed: event.target.checked })} className="size-4 shrink-0 accent-primary" />
            <div className="min-w-0 flex-1">
              <p className={`break-words text-sm font-medium ${task.completed ? "text-muted-foreground line-through" : ""}`}>{task.title}</p>
              {task.due && <p className={`text-xs ${!task.completed && task.due < today() ? "text-destructive" : "text-muted-foreground"}`}>Due {task.due}</p>}
            </div>
            <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove ${task.title}`} disabled={mutation.isPending} onClick={() => mutation.mutate({ type: "remove", id: task.id })}><Trash2 aria-hidden /></Button>
          </div>
        ))}
        {!tasks.length && <p className="text-sm text-muted-foreground">No ongoing tasks yet.</p>}
      </TabsContent>
    </Tabs>
  );
}
