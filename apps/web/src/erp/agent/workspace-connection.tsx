"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { SimpleTable } from "../kit/simple-table";
import { useUI } from "../ui/feedback";
import { CROSSY_FOLDER } from "../lib/crossy-folder";

type ConnectionStatus = {
  enabled: boolean;
  configured: boolean;
  connected: boolean;
  gmailReconnect?: boolean;
  connections: { user_id: string; email: string; connected_at: string }[];
};
const key = ["agent", "workspace"] as const;
const folderKey = ["agent", "workspace-folder"] as const;
type FolderStatus = { status: "exists" | "unavailable" } | { status: "missing"; canCreate: boolean };
async function folderRequest(method = "GET", signal?: AbortSignal): Promise<FolderStatus> {
  const response = await fetch("/api/agent/workspace/folder", { method, cache: "no-store", signal });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? "Google Drive is unavailable.");
  return data;
}
async function workspaceRequest<T>(method = "GET", all = false): Promise<T> {
  const response = await fetch(`/api/agent/workspace${all ? "?all=true" : ""}`, { method, cache: "no-store" });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? "Google Workspace is unavailable.");
  return data as T;
}

/** True when the signed-in user has connected Google Workspace and the owner has it switched on. */
export function useWorkspaceConnected() {
  const status = useQuery({ queryKey: key, queryFn: () => workspaceRequest<ConnectionStatus>(), retry: false });
  return !!status.data?.enabled && !!status.data.connected;
}

export function WorkspaceConnection({ admin = false }: { admin?: boolean }) {
  const qc = useQueryClient();
  const { dialog, close, toast } = useUI();
  const [busy, setBusy] = useState(false);
  const status = useQuery({ queryKey: key, queryFn: () => workspaceRequest<ConnectionStatus>() });
  const folder = useQuery({
    queryKey: folderKey,
    queryFn: ({ signal }) => folderRequest("GET", signal),
    enabled: !admin && !!status.data?.enabled && status.data.connected,
    retry: false,
  });
  const update = async (mode: "connect" | "disconnect", all = false) => {
    setBusy(true);
    try {
      if (mode === "connect") {
        const { url } = await workspaceRequest<{ url: string }>("POST");
        window.location.assign(url);
      } else {
        await workspaceRequest("DELETE", all);
        await qc.cancelQueries({ queryKey: folderKey });
        qc.removeQueries({ queryKey: folderKey });
        close();
        await qc.invalidateQueries({ queryKey: key });
      }
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };
  const createFolder = async () => {
    setBusy(true);
    try {
      await qc.cancelQueries({ queryKey: folderKey });
      qc.setQueryData(folderKey, await folderRequest("POST"));
      toast(`${CROSSY_FOLDER} is ready in Google Drive`, "success");
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };
  if (!status.data) return admin && status.isError ? <p className="text-sm text-destructive">{status.error.message}</p> : null;
  const { configured, enabled, connected, connections, gmailReconnect } = status.data;
  if (!admin && !enabled && !connected) return null;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {connected ? (
          <Button variant="outline" size="sm" disabled={busy} onClick={() => update("disconnect")}>Disconnect Google Workspace</Button>
        ) : (
          <Button variant="outline" size="sm" disabled={busy || !configured || !enabled} onClick={() => update("connect")}>Connect Google Workspace</Button>
        )}
        {!admin && connected && enabled && folder.data?.status === "missing" && (
          folder.data.canCreate ? (
            <Button variant="outline" size="sm" disabled={busy || folder.isFetching} onClick={() => void createFolder()}>
              Create {CROSSY_FOLDER} folder in Drive
            </Button>
          ) : (
            <Button variant="outline" size="sm" disabled={busy || !configured} onClick={() => void update("connect")}>
              Reconnect to create the Drive folder
            </Button>
          )
        )}
        {!admin && connected && enabled && folder.isError && (
          <Button variant="outline" size="sm" disabled={busy || folder.isFetching} onClick={() => void folder.refetch()}>Retry Drive folder check</Button>
        )}
        {!admin && connected && enabled && gmailReconnect && (
          <Button variant="outline" size="sm" disabled={busy || !configured} onClick={() => void update("connect")}>Reconnect Google Workspace for Gmail</Button>
        )}
        {admin && connections.length > 0 && (
          <Button variant="outline" size="sm" onClick={() => dialog("Disconnect all Google Workspace accounts", (
            <div className="space-y-3">
              <p>Users will need to reconnect before Smarty AI can access their Workspace files.</p>
              <Button variant="destructive" onClick={() => update("disconnect", true)}>Disconnect all</Button>
            </div>
          ))}>Disconnect all</Button>
        )}
      </div>
      {admin && (
        <>
          {!configured && <p className="text-sm text-muted-foreground">Set the Workspace OAuth client ID and secret on the server.</p>}
          <SimpleTable cols={["Connected account", "Connected at"]} rows={connections.map(({ email, connected_at }) => [email, new Date(connected_at).toLocaleString("en-PK", { timeZone: "Asia/Karachi" })])} />
        </>
      )}
    </div>
  );
}
