import { serve } from "inngest/next";
import { functions, inngest } from "@/server/inngest";

/** Inngest calls this route to register and run Crossy's background functions (signed requests only in production). */
export const { GET, POST, PUT } = serve({ client: inngest, functions });
