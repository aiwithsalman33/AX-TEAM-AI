import { withUser } from "@/db/client";
import { clock } from "@/features/attendance/service";
import { buildReport, parseFilter, type ReportKind, REPORTS } from "@/features/reports/service";
import { toCsv } from "@/lib/csv";
import { currentUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ kind: string }> }) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Sign in first." }, { status: 401 });
  if (user.mustChangePassword) return Response.json({ error: "Change your password first." }, { status: 403 });
  const { kind } = await params;
  if (!Object.hasOwn(REPORTS, kind)) return Response.json({ error: "Unknown report." }, { status: 404 });

  return withUser(user.id, async (tx) => {
    const { filter, error } = parseFilter(Object.fromEntries(new URL(request.url).searchParams), (await clock(tx)).today);
    if (error) return Response.json({ error }, { status: 400 });
    const report = await buildReport(tx, kind as ReportKind, filter);
    return new Response(toCsv(report.header, report.rows), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${kind}-${filter.from}-to-${filter.to}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  });
}
