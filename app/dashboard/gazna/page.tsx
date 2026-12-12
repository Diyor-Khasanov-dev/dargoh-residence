import { getLocale } from "@/lib/locale";
import { messages } from "@/lib/messages";
import { FinanceScreen } from "../finance/screen";

export async function generateMetadata() {
  return { title: messages[await getLocale()].gazna };
}

export default function GaznaPage(props: PageProps<"/dashboard/gazna">) {
  return <FinanceScreen treasury searchParams={props.searchParams} />;
}
