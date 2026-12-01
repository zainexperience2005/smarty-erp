---
name: setup-smarty-erp
description: Sets up Smarty ERP in Claude. Use when the user runs /setup-smarty-erp or asks to set up, connect, install or check Smarty ERP, its connector, or its Google Drive folder.
---

# Set up Smarty ERP

Work through these steps in order, tell the user in one short line what each step found, and stop to help when one fails. Do not ask for passwords, API keys or tokens: sign-in happens in the browser.

1. **Smarty ERP connector.** This plugin adds the `smarty-erp` connector (https://smarty-erp-zain.vercel.app/api/mcp). Call `list_companies`.
   - If it answers, report the companies and the user's role in each (CEO, Chartered Accountant, Admin or Member).
   - If Claude asks to connect or authorise, tell the user to click **Connect**, sign in with Google using the email their Smarty ERP admin added, then click **Allow**, and try `list_companies` again.
   - If it says the account was not added or access is turned off, tell the user to ask their CEO or admin to add them in Smarty ERP › Settings › Manage users (or to turn the connector on in Settings › Connector).
2. **Google Workspace.** Smarty ERP files are kept with Claude's own Google Drive, Docs and Sheets connectors, not through the ERP. Check that a Google Drive connector is available. If it is not, tell the user to turn on Google Drive (and Google Docs / Sheets if offered) in Claude's Settings › Connectors, then continue.
3. **Smarty ERP System folder.** Search Google Drive for a folder named exactly **Smarty ERP System** (it may already exist, because Smarty ERP's own AI agent uses it).
   - If one exists, use it. If several exist, use the most recently modified and mention the others.
   - If none exists, create a folder named **Smarty ERP System** in My Drive.
   - Inside it, make sure there is one subfolder per company from step 1 (named exactly like the company). Create the missing ones.
   - Tell the user the folder link.
4. **Finish.** Summarise in three lines: companies connected, Drive folder ready (with link), and two example asks, e.g. "Show Ravi Labs' profit and loss for this financial year" and "Export Pixel Peak Studios' open invoices to a Google Sheet".
