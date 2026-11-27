import { Link } from "react-router";
import { copy } from "../copy.ts";

export function Notice({ title, text }: { title: string; text: string }) {
  return (
    <main className="mx-auto max-w-xl p-4">
      <h1 className="text-2xl font-bold">{title}</h1>
      <p className="mt-2">{text}</p>
      <Link to="/" className="mt-4 inline-block underline">
        {copy.back}
      </Link>
    </main>
  );
}
