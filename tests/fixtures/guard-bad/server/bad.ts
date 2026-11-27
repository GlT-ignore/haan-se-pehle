export const verdict = "Your answer is correct.";

export function progress(n: number, total: number): string[] {
  return [
    `Part ${n} of ${total}`,
    `Part ${n} out of ${total}`,
    `${n} / ${total}`,
    `${n} में से ${total}`,
    `${n} mein se ${total}`,
  ];
}
