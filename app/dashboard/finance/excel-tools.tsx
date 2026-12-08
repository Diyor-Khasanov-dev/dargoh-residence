import { ExcelImport as ImportForm } from "@/app/ui/excel-import";
import type { Locale } from "@/lib/messages";
import { importWorkbook } from "./excel-action";

export function ExcelImport({ locale }: { locale: Locale }) {
  return <ImportForm locale={locale} template="/dashboard/finance/excel?template=1" help="excelHelp" submit={importWorkbook} />;
}
