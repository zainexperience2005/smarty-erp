# Smarty ERP plugin for Claude

- Adds the Smarty ERP connector (https://smarty-erp-zain.vercel.app/api/mcp).
- `/setup-smarty-erp` connects it, checks Claude's Google Drive connector and prepares the **Smarty ERP System** folder in Drive (one subfolder per company).
- The `smarty-erp` skill tells Claude how to read and change the books, and to save every export or memo in that Drive folder.

Sign in with Google using an email that was added in Smarty ERP › Settings › Manage users.
