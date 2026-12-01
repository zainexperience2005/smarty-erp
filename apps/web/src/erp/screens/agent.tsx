"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, ChevronRight, Ellipsis, Folder, FolderOpen, FolderPlus, MessageSquarePlus, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "../kit";
import { DialogForm, TextInput } from "../kit/fields";
import { WorkspaceConnection } from "../agent/workspace-connection";
import { AgentChat } from "../agent/agent-chat";
import type { AgentUIMessage } from "../agent/types";
import { useUI } from "../ui/feedback";

type Thread = { id: string; title: string; updated: string; archived?: boolean; folder?: string | null };
type ChatFolder = { id: string; name: string };
const threadsKey = ["agent", "threads"] as const;
const foldersKey = ["agent", "folders"] as const;
const archivedKey = ["agent", "threads", "archived"] as const;
const newId = () => crypto.randomUUID();

async function json<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { cache: "no-store", ...init });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? "Request failed");
  return body as T;
}

export function AgentScreen() {
  const router = useRouter();
  const pathname = usePathname();
  const qc = useQueryClient();
  const { dialog, toast, close } = useUI();
  const params = useSearchParams();
  const open = params.get("thread");
  // A new conversation gets an id now; it is created on the server with its first message.
  const [fresh, setFresh] = useState<{ id: string; folderId?: string }>(() => ({ id: newId() }));
  const current = open ?? fresh.id;

  const [view, setView] = useState<"chats" | "archived">("chats");
  const threads = useQuery({ queryKey: threadsKey, queryFn: () => json<{ threads: Thread[] }>("/api/agent/threads").then((r) => r.threads) });
  const archived = useQuery({
    queryKey: archivedKey,
    queryFn: () => json<{ threads: Thread[] }>("/api/agent/threads?archived=1").then((r) => r.threads),
  });
  const folders = useQuery({ queryKey: foldersKey, queryFn: () => json<{ folders: ChatFolder[] }>("/api/agent/folders").then((r) => r.folders) });
  // Folders start open; the user can fold them away.
  const [closed, setClosed] = useState<Set<string>>(() => new Set());
  const toggleFolder = (id: string) => setClosed((c) => { const n = new Set(c); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const openThread = threads.data?.find((t) => t.id === current) ?? archived.data?.find((t) => t.id === current);
  const known = !!openThread;
  const list = view === "archived" ? archived : threads;
  const history = useQuery({
    queryKey: ["agent", "thread", current],
    queryFn: () => json<{ messages: AgentUIMessage[] }>(`/api/agent/threads/${current}`).then((r) => r.messages),
    enabled: !!open && !!known,
  });

  const select = (id: string | null) => router.push(id ? `${pathname}?thread=${id}` : pathname);
  const startNew = (folder?: ChatFolder) => {
    setFresh({ id: newId(), folderId: folder?.id });
    if (folder) setClosed((c) => { const n = new Set(c); n.delete(folder.id); return n; });
    select(null);
  };
  // Invalidates the active and archived lists together (archivedKey starts with threadsKey).
  const refresh = () => qc.invalidateQueries({ queryKey: threadsKey });
  const rename = (t: Thread) =>
    dialog(
      "Rename conversation",
      <DialogForm
        columns={1}
        submitLabel="Rename"
        onSubmit={async (v) => {
          try {
            await json(`/api/agent/threads/${t.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: v.title }) });
            await refresh();
            close();
          } catch (e) {
            toast((e as Error).message, "error");
          }
        }}
      >
        <TextInput label="Title" name="title" defaultValue={t.title} maxLength={80} required autoFocus />
      </DialogForm>,
      { size: "sm" },
    );
  const archive = async (t: Thread, archive = true) => {
    try {
      await json(`/api/agent/threads/${t.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ archived: archive }) });
      await refresh();
      if (archive && t.id === current) startNew();
      toast(archive ? "Conversation archived" : "Conversation moved back to chats", "success");
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };
  const remove = (t: Thread) =>
    dialog(
      "Delete conversation",
      <DialogForm
        columns={1}
        submitLabel="Delete"
        onSubmit={async () => {
          try {
            await json(`/api/agent/threads/${t.id}?permanent=1`, { method: "DELETE" });
            qc.removeQueries({ queryKey: ["agent", "thread", t.id] });
            await refresh();
            if (t.id === current) startNew();
            close();
            toast("Conversation deleted", "success");
          } catch (e) {
            toast((e as Error).message, "error");
          }
        }}
      >
        <p className="text-sm">
          Delete “{t.title}” and all its messages? This cannot be undone. Usage and cost records are kept.
        </p>
      </DialogForm>,
      { size: "sm" },
    );

  const patchThread = (t: Thread, body: object) =>
    json(`/api/agent/threads/${t.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const moveTo = async (t: Thread, folder: ChatFolder | null) => {
    try {
      await patchThread(t, { folder: folder?.id ?? null });
      await refresh();
      if (folder) setClosed((c) => { const n = new Set(c); n.delete(folder.id); return n; });
      toast(folder ? `Moved to ${folder.name}` : "Moved out of the folder", "success");
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };
  /** New folder; with a conversation, it is moved into the new folder straight away. */
  const newFolder = (t?: Thread) =>
    dialog(
      "New folder",
      <DialogForm
        columns={1}
        submitLabel={t ? "Create and move" : "Create folder"}
        onSubmit={async (v) => {
          try {
            const { folder } = await json<{ folder: ChatFolder }>("/api/agent/folders", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: v.name }) });
            await qc.invalidateQueries({ queryKey: foldersKey });
            close();
            if (t) await moveTo(t, folder);
            else toast(`Folder ${folder.name} created`, "success");
          } catch (e) {
            toast((e as Error).message, "error");
          }
        }}
      >
        <TextInput label="Folder name" name="name" maxLength={60} required autoFocus placeholder="e.g. Month-end, Tax, Board" />
      </DialogForm>,
      { size: "sm" },
    );
  const renameFolder = (f: ChatFolder) =>
    dialog(
      "Rename folder",
      <DialogForm
        columns={1}
        submitLabel="Rename"
        onSubmit={async (v) => {
          try {
            await json(`/api/agent/folders/${f.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: v.name }) });
            await qc.invalidateQueries({ queryKey: foldersKey });
            close();
          } catch (e) {
            toast((e as Error).message, "error");
          }
        }}
      >
        <TextInput label="Folder name" name="name" defaultValue={f.name} maxLength={60} required autoFocus />
      </DialogForm>,
      { size: "sm" },
    );
  const deleteFolder = (f: ChatFolder) =>
    dialog(
      "Delete folder",
      <DialogForm
        columns={1}
        submitLabel="Delete folder"
        onSubmit={async () => {
          try {
            await json(`/api/agent/folders/${f.id}`, { method: "DELETE" });
            await Promise.all([qc.invalidateQueries({ queryKey: foldersKey }), refresh()]);
            close();
            toast(`Folder ${f.name} deleted`, "success");
          } catch (e) {
            toast((e as Error).message, "error");
          }
        }}
      >
        <p className="text-sm">Delete the folder “{f.name}”? Its conversations are kept and move back to Chats.</p>
      </DialogForm>,
      { size: "sm" },
    );

  const threadRow = (t: Thread, nested = false) => (
    <div key={t.id} className={cn("group flex items-center gap-1 rounded-md", nested && "ml-4", t.id === current && "bg-muted")}>
      <button type="button" className="flex min-w-0 flex-1 items-center gap-1.5 px-2 py-1.5 text-left text-sm" onClick={() => select(t.id)} aria-current={t.id === current ? "page" : undefined}>
        {view === "archived" && <Archive aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />}
        <span className="truncate">{t.title}</span>
      </button>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="ghost" size="icon-xs" aria-label={`Actions for ${t.title}`} />}>
          <Ellipsis />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuGroup>
            <DropdownMenuItem onClick={() => rename(t)}>Rename</DropdownMenuItem>
            {view === "chats" && (
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>Move to folder</DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="min-w-44">
                  {(folders.data ?? []).map((f) => (
                    <DropdownMenuItem key={f.id} disabled={t.folder === f.id} onClick={() => moveTo(t, f)}>
                      <Folder aria-hidden /> {f.name}
                    </DropdownMenuItem>
                  ))}
                  {t.folder && <DropdownMenuItem onClick={() => moveTo(t, null)}>No folder</DropdownMenuItem>}
                  {(folders.data?.length || t.folder) ? <DropdownMenuSeparator /> : null}
                  <DropdownMenuItem onClick={() => newFolder(t)}>
                    <FolderPlus aria-hidden /> New folder…
                  </DropdownMenuItem>
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            )}
            {view === "archived" ? (
              <DropdownMenuItem onClick={() => archive(t, false)}>Unarchive</DropdownMenuItem>
            ) : (
              <DropdownMenuItem onClick={() => archive(t)}>Archive</DropdownMenuItem>
            )}
            <DropdownMenuItem variant="destructive" onClick={() => remove(t)}>
              Delete
            </DropdownMenuItem>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
  const folderIds = new Set((folders.data ?? []).map((f) => f.id));
  const unfiled = (list.data ?? []).filter((t) => view === "archived" || !t.folder || !folderIds.has(t.folder));

  return (
    <div className="mx-auto flex h-[calc(100dvh-var(--topbar-height,52px))] w-full max-w-[1440px] flex-col gap-4 p-4 md:p-6">
      <PageHeader
        crumbs={[{ label: "Smarty AI Agent" }]}
        title="Agent"
        description="Ask about your books. Conversations are private to you."
        primary={
          <Button size="lg" onClick={() => startNew()}>
            <MessageSquarePlus data-icon="inline-start" /> New chat
          </Button>
        }
      />
      <WorkspaceConnection />
      {params.get("workspace") === "failed" && <p role="status" className="text-sm text-destructive">Google Workspace connection failed. Use the Google account you sign in with and try again.</p>}
      <div className="grid min-h-0 flex-1 gap-4 md:grid-cols-[16rem_1fr]">
        <nav aria-label="Conversations" className="hidden min-h-0 flex-col gap-1 overflow-y-auto rounded-xl border bg-card p-2 md:flex">
          <div role="tablist" aria-label="Conversation list" className="mb-1 grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
            {(["chats", "archived"] as const).map((v) => (
              <button
                key={v}
                type="button"
                role="tab"
                aria-selected={view === v}
                onClick={() => setView(v)}
                className={cn("rounded-md px-2 py-1 text-xs font-medium text-muted-foreground", view === v && "bg-background text-foreground shadow-sm")}
              >
                {v === "chats" ? "Chats" : `Archived${archived.data?.length ? ` (${archived.data.length})` : ""}`}
              </button>
            ))}
          </div>
          {view === "chats" && (
            <Button variant="ghost" size="sm" className="justify-start text-muted-foreground" onClick={() => newFolder()}>
              <FolderPlus aria-hidden /> New folder
            </Button>
          )}
          {view === "chats" && (folders.data ?? []).map((f) => {
            const inside = (threads.data ?? []).filter((t) => t.folder === f.id);
            const isOpen = !closed.has(f.id);
            return (
              <div key={f.id} className="flex flex-col gap-0.5">
                <div className="group flex items-center gap-1 rounded-md hover:bg-muted/60">
                  <button type="button" className="flex min-w-0 flex-1 items-center gap-1.5 px-2 py-1.5 text-left text-sm font-medium" aria-expanded={isOpen} onClick={() => toggleFolder(f.id)}>
                    <ChevronRight aria-hidden className={cn("size-3.5 shrink-0 text-muted-foreground transition-transform", isOpen && "rotate-90")} />
                    {isOpen ? <FolderOpen aria-hidden className="size-4 shrink-0 text-brand-dark" /> : <Folder aria-hidden className="size-4 shrink-0 text-brand-dark" />}
                    <span className="truncate">{f.name}</span>
                    <span className="ml-auto text-xs font-normal text-muted-foreground">{inside.length}</span>
                  </button>
                  <Button variant="ghost" size="icon-xs" aria-label={`New chat in ${f.name}`} title={`New chat in ${f.name}`} onClick={() => startNew(f)}>
                    <Plus aria-hidden />
                  </Button>
                  <DropdownMenu>
                    <DropdownMenuTrigger render={<Button variant="ghost" size="icon-xs" aria-label={`Actions for folder ${f.name}`} />}>
                      <Ellipsis />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuGroup>
                        <DropdownMenuItem onClick={() => renameFolder(f)}>Rename folder</DropdownMenuItem>
                        <DropdownMenuItem variant="destructive" onClick={() => deleteFolder(f)}>Delete folder</DropdownMenuItem>
                      </DropdownMenuGroup>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
                {isOpen && (inside.length ? inside.map((t) => threadRow(t, true)) : <p className="ml-9 py-1 text-xs text-muted-foreground">No chats yet</p>)}
              </div>
            );
          })}
          {view === "chats" && !!folders.data?.length && !!unfiled.length && <p className="mt-1 px-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Chats</p>}
          {list.isPending ? (
            [0, 1, 2].map((i) => <Skeleton key={i} className="h-8" />)
          ) : unfiled.length || (view === "chats" && list.data?.length) ? (
            unfiled.map((t) => threadRow(t))
          ) : (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>{view === "archived" ? "No archived conversations" : "No conversations yet"}</EmptyTitle>
                <EmptyDescription>
                  {view === "archived" ? "Conversations you archive are kept here." : "Your questions and answers are kept here."}
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
        </nav>
        <section aria-label="Conversation" className="min-h-0 overflow-hidden rounded-xl border bg-card">
          {open && known && history.isPending ? (
            <div className="flex flex-col gap-3 p-4">
              <Skeleton className="h-10 w-2/3 self-end" />
              <Skeleton className="h-24" />
            </div>
          ) : (
            <AgentChat key={current} threadId={current} folderId={open ? undefined : fresh.folderId} initialMessages={open && known ? (history.data ?? []) : []} onFirstMessage={() => setTimeout(refresh, 1500)} onFinish={refresh} />
          )}
        </section>
      </div>
    </div>
  );
}
