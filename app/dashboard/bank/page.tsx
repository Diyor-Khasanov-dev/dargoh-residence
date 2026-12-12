import { getLocale } from "@/lib/locale";
import { messages } from "@/lib/messages";
import { FinanceScreen } from "../finance/screen";

export async function generateMetadata() {
  return { title: messages[await getLocale()].bank };
}

export default function BankPage(props: PageProps<"/dashboard/bank">) {
  return <FinanceScreen treasury searchParams={props.searchParams} />;
}
