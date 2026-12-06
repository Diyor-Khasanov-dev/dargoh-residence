import { messages, type Locale } from "@/lib/messages";
import { transportFields, type MovementTransport } from "@/lib/warehouse";

export function TransportDetails({ locale, transport }: { locale: Locale; transport?: MovementTransport }) {
  if (!transport) return "—";
  const t = messages[locale];
  return <dl className="movement-transport">{transportFields.map(key => transport[key] && (
    <div key={key}><dt>{t[key]}</dt><dd>{transport[key]}</dd></div>
  ))}</dl>;
}
