import { afterEach, describe, expect, it, vi } from "vitest";
import { filesFrom, workspaceFolderStatus } from "@/server/agent/workspace-tools";
import { workspaceInstructions } from "@/server/agent/workspace-folder";

const { mockClient, mockAccess, query } = vi.hoisted(() => ({
  mockClient: vi.fn(), mockAccess: vi.fn(), query: vi.fn(),
}));
vi.mock("@ai-sdk/mcp", () => ({ createMCPClient: mockClient }));
vi.mock("@/server/agent/workspace", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/server/agent/workspace")>(),
  workspaceAccess: mockAccess,
}));
vi.mock("@/server/db", () => ({ getPool: () => ({ query }) }));
afterEach(() => vi.resetAllMocks());

describe("Workspace folder setup", () => {
  const title = "Smarty ERP System";
  const mimeType = "application/vnd.google-apps.folder";
  const signal = new AbortController().signal;

  function setup(result: unknown, writable = true) {
    const fileScope = "https://www.googleapis.com/auth/drive.file";
    mockAccess.mockResolvedValue({ token: "token", fileScope, scopes: [
      "https://www.googleapis.com/auth/drive.readonly", ...(writable ? [fileScope] : []),
    ] });
    const create = vi.fn().mockResolvedValue({ structuredContent: { id: "new-folder" } });
    mockClient.mockResolvedValue({
      tools: async () => ({ search_files: { execute: async () => result }, create_file: { execute: create } }),
      close: vi.fn(),
    });
    return create;
  }

  it("checks without creating and creates a missing folder only on request", async () => {
    const create = setup({ structuredContent: { files: [] } });
    await expect(workspaceFolderStatus("user", false, signal)).resolves.toEqual({ status: "missing", canCreate: true });
    expect(create).not.toHaveBeenCalled();
    await expect(workspaceFolderStatus("user", true, signal)).resolves.toEqual({ status: "exists" });
    expect(create).toHaveBeenCalledWith({ title, contentMimeType: mimeType }, expect.any(Object));
    expect(query).toHaveBeenCalledWith(expect.any(String), ["agent-drive-folder:user", JSON.stringify({ id: "new-folder", name: title })]);
  });

  it("reuses an existing folder and leaves a read-only connection unchanged", async () => {
    const existing = setup({ structuredContent: { files: [{ id: "existing", title, mimeType }] } });
    await expect(workspaceFolderStatus("user", true, signal)).resolves.toEqual({ status: "exists" });
    expect(existing).not.toHaveBeenCalled();
    const readOnly = setup({ structuredContent: { files: [] } }, false);
    await expect(workspaceFolderStatus("user", true, signal)).resolves.toEqual({ status: "missing", canCreate: false });
    expect(readOnly).not.toHaveBeenCalled();
  });

  it("does not create a folder when the Drive check fails", async () => {
    const create = setup({ isError: true });
    await expect(workspaceFolderStatus("user", true, signal)).rejects.toThrow("Drive folder check failed");
    expect(create).not.toHaveBeenCalled();
  });

});

describe("filesFrom (Drive MCP search results)", () => {
  const folder = { id: "f1", title: "Smarty ERP System", mimeType: "application/vnd.google-apps.folder" };

  it("reads files from structuredContent", () => {
    expect(filesFrom({ structuredContent: { files: [folder] } })).toEqual([folder]);
  });

  it("reads files from JSON in the first text part", () => {
    expect(filesFrom({ content: [{ type: "text", text: JSON.stringify({ files: [folder], nextPageToken: "x" }) }] })).toEqual([folder]);
  });

  it("ignores errors, plain text and entries without an id", () => {
    expect(filesFrom({ isError: true, content: [{ type: "text", text: "Permission denied" }] })).toEqual([]);
    expect(filesFrom({ structuredContent: { files: [{ title: "no id" }] } })).toEqual([]);
    expect(filesFrom(undefined)).toEqual([]);
  });
});

describe("workspaceInstructions (system prompt)", () => {
  const text = workspaceInstructions();

  it("checks for the Smarty ERP System folder before anything else", () => {
    const check = text.indexOf("1. Check whether the folder exists");
    expect(check).toBeGreaterThan(0);
    expect(text).toContain("title = 'Smarty ERP System' and mimeType = 'application/vnd.google-apps.folder'");
    expect(check).toBeLessThan(text.indexOf("2. If it does not exist"));
    expect(text.indexOf("2. If it does not exist")).toBeLessThan(text.indexOf("3. Create every new Doc"));
  });

  it("keeps every new Doc, Sheet and Drive file in the folder", () => {
    expect(text).toContain("The first file you create makes the \"Smarty ERP System\" folder automatically");
    expect(text).toContain("Never create Crossy files anywhere else, and never create a folder of your own.");
    expect(text).toContain("look inside the folder first");
  });
});
