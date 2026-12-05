export function whatsAppLink(phone: string | undefined, text: string): string {
  const to = phone ? `91${phone}` : "";
  return `https://wa.me/${to}?text=${encodeURIComponent(text)}`;
}

export function inBoth(
  message: Record<"hi" | "te" | "en", string>,
  lang: "hi" | "te" | "en",
): string {
  return lang === "en" ? message.en : `${message[lang]}\n\n${message.en}`;
}

const IST = "Asia/Kolkata";

export function dayLabel(date: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00.000Z`));
}

export function timeLabel(iso: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    timeZone: IST,
  }).format(new Date(iso));
}
