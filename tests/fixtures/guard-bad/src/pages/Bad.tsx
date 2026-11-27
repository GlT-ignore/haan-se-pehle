export function Bad({ n, total }: { n: number; total: number }) {
  return (
    <section>
      <p>You failed this part.</p>
      <p>
        Part {n} of {total}
      </p>
      <p>{`Try ${n} of ${total}`}</p>
      <p>
        You scored well on this part, so Saathi moves on to the next one now.
      </p>
    </section>
  );
}
