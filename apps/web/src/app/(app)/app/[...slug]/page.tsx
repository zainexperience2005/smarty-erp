import { Suspense } from "react";
import { RouteScreen } from "@/erp/shell/route-screen";

/**
 * Every /app/... path: the shell picks the screen from the URL. The dynamic segment renders behind
 * <Suspense> so the route keeps a static App Shell (Next 16 instant navigation).
 */
export default function AppRoutePage() {
  return (
    <Suspense>
      <RouteScreen />
    </Suspense>
  );
}
