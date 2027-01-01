import { getLocale } from "@/lib/locale";
import { messages } from "@/lib/messages";
import { tableWorkbook, workbookRows } from "@/lib/table-export";
import { findWorkers, requireDirector } from "@/lib/worker-data";
import { employmentToday, parseWorkerQuery, workerStatus } from "@/lib/workers";

export async function GET(request: Request) {
  await requireDirector();
  const t = messages[await getLocale()];
  const today = employmentToday();
  const query = parseWorkerQuery(Object.fromEntries(new URL(request.url).searchParams));
  return tableWorkbook(request, "workers", t.workers, [
    { header: t.fullName, width: 32 }, { header: t.role, width: 20 }, { header: t.startDate, width: 23 },
    { header: t.endDate, width: 23 }, { header: t.status, width: 22 },
  ], workbookRows(findWorkers(query), (worker) => [
    worker.fullName || worker.username || t[worker.role], t[worker.role], worker.startDate ?? "",
    worker.endDate ?? t.ongoing, t[workerStatus(worker, today)],
  ]));
}
