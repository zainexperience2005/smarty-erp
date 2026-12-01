# Smarty ERP for ChatGPT

ChatGPT has no installable plugin files. It connects to Smarty ERP through its **custom connector (MCP)** support, using the Smarty ERP connector:

**Connector URL:** https://smarty-erp-zain.vercel.app/api/mcp

## Connect (about 2 minutes)
1. In ChatGPT, open **Settings › Apps & Connectors › Advanced settings** and turn on **Developer mode**. On Business, Enterprise or Edu plans, a workspace admin may need to allow custom connectors first.
2. Go back to **Apps & Connectors** and click **Create** (or **Add custom connector**).
   - Name: `Smarty ERP`
   - Description: `Multi-company accounting: reports, transactions, contacts and records`
   - MCP server URL: the connector URL above
   - Authentication: **OAuth**. Leave client ID and secret empty: ChatGPT registers itself automatically.
   - Tick "I trust this application" and click **Create**.
3. ChatGPT opens the Smarty ERP sign-in page. Sign in with Google using the email your Smarty ERP admin added, then click **Allow**.
4. In a chat, choose **Developer mode** in the tools menu and turn on **Smarty ERP**.

## Use it well
- For best results, paste the text from `instructions.md` into a ChatGPT **Project's instructions** (or your custom instructions). It tells ChatGPT how to work with Smarty ERP and where to save files in Google Drive.
- Reading (reports, transactions, contacts) runs straight away. Creating, updating or deleting records is marked as a change, so ChatGPT asks you to confirm each one. Every change runs with your Smarty ERP role and is recorded in the audit log.
- To save exports and memos to Google Drive, also connect ChatGPT's own **Google Drive** connector. Files go in the **Smarty ERP System** folder (one subfolder per company).

## What ChatGPT can and can't do here
- Can: everything the Smarty ERP connector offers (list companies, run reports, search and read transactions and records, create, update and delete records with confirmation).
- Can't: the Claude-only `/setup-smarty-erp` command. Follow the steps above instead.
- Custom connectors need a ChatGPT plan with Developer mode or custom connectors enabled.
