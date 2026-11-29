import { createContext } from "react";

// True inside the demo tour: the screens shown there have no top bar of their own, so no Sign out and no second logo.
export const InTour = createContext(false);
