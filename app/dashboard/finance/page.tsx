import { getLocale } from "@/lib/locale";
import { messages } from "@/lib/messages";
import { FinanceScreen } from "./screen";

export async function generateMetadata() {
  return { title: messages[await getLocale()].finance };
}

export default function FinancePage(props: PageProps<"/dashboard/finance">) {
  return <FinanceScreen searchParams={props.searchParams} />;
}
