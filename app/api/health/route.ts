import { getDatabase } from "@/lib/database";

export const runtime = "nodejs";

export async function GET() {
  let database: "reachable" | "unavailable" = "unavailable";

  try {
    await getDatabase().command({ ping: 1 }, { timeoutMS: 2000, signal: AbortSignal.timeout(2000) });
    database = "reachable";
  } catch {
    // Keep driver errors and connection details out of the public response.
  }

  const healthy = database === "reachable";
  return Response.json({
    service: "",
    status: healthy ? "working" : "degraded",
    timestamp: new Date().toISOString(),
    checks: { application: "working", database },
  }, {
    status: healthy ? 200 : 503,
    headers: { "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" },
  });
}
