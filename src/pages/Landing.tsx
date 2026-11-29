import { Link } from "react-router";
import { KeyStrip } from "../components/KeyStrip.tsx";
import { copy } from "../copy.ts";

export function Landing() {
  return (
    <>
      <main className="mx-auto max-w-xl p-4">
        <h1 className="text-3xl font-bold">{copy.productName}</h1>
        <p className="mt-2">{copy.tagline}</p>
        <div className="mt-6 flex flex-col gap-3">
          <Link
            to="/staff/new"
            className="rounded border bg-black p-3 text-center text-white"
          >
            {copy.talk}
          </Link>
          <Link to="/demo" className="rounded border p-3 text-center">
            {copy.playDemo}
          </Link>
        </div>
        <KeyStrip />
      </main>
      <footer className="mx-auto max-w-xl p-4 text-sm">{copy.footer}</footer>
    </>
  );
}
