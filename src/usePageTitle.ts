import { useEffect } from "react";
import { copy } from "./copy.ts";

// Each route names itself in the tab after the product name, so open tabs tell the screens apart.
export function usePageTitle(name: string | undefined) {
  useEffect(() => {
    document.title = name ? `${copy.productName} · ${name}` : copy.productName;
  }, [name]);
}
