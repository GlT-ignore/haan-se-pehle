export const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-saathi";

// Pill sizes come from the Figma "Control pill" component: secondary 60 px, primary 66 px tall. The minimum height
// holds the 60 px on screens where the 1 px border rounds down.
export const pill = {
  primary: `inline-flex cursor-pointer items-center justify-center gap-2.5 rounded-full bg-ink py-[18px] pr-7 pl-6 text-xl leading-[30px] text-surface transition-colors not-disabled:hover:bg-ink-2 disabled:cursor-default disabled:opacity-60 ${focus}`,
  secondary: `inline-flex min-h-15 cursor-pointer items-center justify-center gap-2.5 rounded-full border border-hairline bg-surface py-[13px] pr-[22px] pl-[18px] text-xl leading-[30px] text-ink transition-colors not-disabled:hover:border-ink-3 not-disabled:hover:bg-canvas ${focus}`,
};

// The Figma Help and Listen chips: 42 px tall, icon and one label.
export const chip =
  "flex h-[42px] items-center gap-2 rounded-full border border-hairline bg-surface font-semibold";

// The text link back to the screen before ("All conversations"), with a 44 px tap target.
export const backLink = `inline-flex min-h-11 items-center self-start font-semibold text-saathi underline-offset-4 hover:underline ${focus}`;

export const card =
  "flex flex-col rounded-3xl border border-hairline bg-surface shadow-card";
