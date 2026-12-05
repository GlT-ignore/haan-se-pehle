import { useEffect } from "react";
import { copy } from "./copy.ts";

export function usePageTitle(name: string | undefined) {
  useEffect(() => {
    document.title = name ? `${copy.productName} · ${name}` : copy.productName;
  }, [name]);
}
