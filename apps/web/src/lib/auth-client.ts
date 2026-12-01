"use client";

import { createAuthClient } from "better-auth/react";

/** Same-origin auth client (works in the browser and inside the Mac desktop app). */
export const authClient = createAuthClient();
