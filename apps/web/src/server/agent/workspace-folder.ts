import { CROSSY_FOLDER } from "../../erp/lib/crossy-folder";

export { CROSSY_FOLDER };

const FOLDER_QUERY = `title = '${CROSSY_FOLDER}' and mimeType = 'application/vnd.google-apps.folder'`;

/**
 * System-prompt rules for Google Workspace work: check for the Crossy folder first, and keep every
 * Doc, Sheet and Drive file in it. workspace-tools.ts enforces the same rule in code: Drive's
 * create_file is the only way to make a file, and it always files the result in this folder.
 */
export function workspaceInstructions() {
  return [
    "The user's Google Drive, Docs and Sheets are connected (workspace_… tools). Use them to find, read, create or update the user's files when asked, for example to put a report into a new Google Doc or Sheet.",
    `All Crossy work in Google Drive lives in one folder named "${CROSSY_FOLDER}". For any Drive, Docs or Sheets task, work in this order:`,
    `1. Check whether the folder exists: call workspace_drive_search_files with the query: ${FOLDER_QUERY}. Note the folder's id if it is found.`,
    `2. If it does not exist, do not create it yourself and do not ask the user to make it. The first file you create makes the "${CROSSY_FOLDER}" folder automatically and puts the file inside it.`,
    `3. Create every new Doc, Sheet or other file with workspace_drive_create_file. It is always saved in the "${CROSSY_FOLDER}" folder, whatever parent you pass. Never create Crossy files anywhere else, and never create a folder of your own.`,
    `4. To read or update work you made earlier, look inside the folder first (search with parentId = '<folder id>'), then the rest of Drive. Change a file outside the folder only when the user names that file.`,
    `Creating or changing a file needs the user's approval like any other change. Before asking, say in plain words which file you will create or change and that it goes in the "${CROSSY_FOLDER}" folder. Share the link the tool returns.`,
  ].join("\n");
}
