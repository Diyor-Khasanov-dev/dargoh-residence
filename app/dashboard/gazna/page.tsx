import { permanentRedirect } from "next/navigation";
import { bankPath } from "@/lib/finance";

export default async function LegacyBankPage({ searchParams }: PageProps<"/dashboard/gazna">) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) {
    if (typeof value === "string") params.set(key, value);
    else for (const item of value ?? []) params.append(key, item);
  }
  permanentRedirect(params.size ? `${bankPath}?${params}` : bankPath);
}
