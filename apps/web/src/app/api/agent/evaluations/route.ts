import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/server/auth";
import { isOwner, requireMember } from "@/server/erp/engine";

const json = (data: object, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
const artifact = z.object({
  created: z.iso.datetime(),
  results: z.array(z.object({
    model: z.string().max(160), case: z.string().max(100), scores: z.record(z.string(), z.number().min(0).max(1)),
    input: z.number().int().nonnegative(), output: z.number().int().nonnegative(), costMicroUsd: z.string().regex(/^\d+$/),
  })).max(1000),
});

export async function GET(req: NextRequest) {
  const user = await getSessionUser(req.headers);
  if (!user) return json({ error: "Sign in required" }, 401);
  if (!isOwner(await requireMember(), user.id)) return json({ error: "Owner access required" }, 403);
  const configuredLink = process.env.AGENT_EVAL_RUN_URL ?? "";
  const link = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/actions\/runs\/\d+$/.test(configuredLink) ? configuredLink : null;
  const raw = process.env.AGENT_EVAL_RESULTS_JSON;
  if (!raw) return json({ link, results: [], created: null });
  try {
    const data = artifact.parse(JSON.parse(raw));
    const models = new Map<string, { model: string; cases: number; count: number; sum: number; input: number; output: number; cost: bigint }>();
    for (const row of data.results) {
      const summary = models.get(row.model) ?? { model: row.model, cases: 0, count: 0, sum: 0, input: 0, output: 0, cost: 0n };
      const scores = Object.values(row.scores);
      summary.cases++;
      summary.count += scores.length;
      summary.sum += scores.reduce((sum, score) => sum + score, 0);
      summary.input += row.input;
      summary.output += row.output;
      summary.cost += BigInt(row.costMicroUsd);
      models.set(row.model, summary);
    }
    return json({ link, created: data.created, results: [...models.values()].map(({ model, cases, count, sum, input, output, cost }) => ({
      model, cases, score: count ? sum / count : null, input, output, costMicroUsd: cost.toString(),
    })) });
  } catch {
    return json({ error: "The evaluation artifact is invalid." }, 503);
  }
}
