"use client";

import { useEffect, useState } from "react";
import { Download, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * In-app PDF preview (CLAUDE.md Phase 11.6). Every response carries `X-Frame-Options: DENY`, so an
 * <iframe> cannot load our own PDF URL directly: fetch it, then show it from a blob: URL instead.
 */
export function PdfPreview({ url, title, className }: { url: string; title: string; className?: string }) {
  const [state, setState] = useState<{ url: string; blob?: string; error?: string }>({ url });
  useEffect(() => {
    const controller = new AbortController();
    let blob = "";
    fetch(url, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw Error((await response.json().catch(() => null))?.error ?? "Could not load the PDF preview");
        blob = URL.createObjectURL(await response.blob());
        if (!controller.signal.aborted) setState({ url, blob });
      })
      .catch((e: Error) => {
        if (!controller.signal.aborted) setState({ url, error: e.message });
      });
    return () => {
      controller.abort();
      if (blob) URL.revokeObjectURL(blob);
    };
  }, [url]);
  const current = state.url === url ? state : { url };
  if (current.blob) return <iframe title={title} src={current.blob} className={cn("h-[60vh] min-h-56 w-full rounded-md border bg-muted", className)} />;
  return (
    <div className={cn("flex h-[60vh] min-h-56 w-full items-center justify-center rounded-md border bg-muted/40 p-6 text-sm text-muted-foreground", className)} role="status">
      {current.error ?? "Loading preview…"}
    </div>
  );
}

/** "Open printable PDF" and "Download PDF" for a PDF route that accepts `?download=1`. */
export function PdfLinks({ url }: { url: string }) {
  const download = url + (url.includes("?") ? "&" : "?") + "download=1";
  return (
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" nativeButton={false} render={<a href={url} target="_blank" rel="noreferrer" />}>
        <ExternalLink aria-hidden /> Open printable PDF
      </Button>
      <Button variant="outline" nativeButton={false} render={<a href={download} />}>
        <Download aria-hidden /> Download PDF
      </Button>
    </div>
  );
}
