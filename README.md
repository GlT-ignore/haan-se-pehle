# Haan Se Pehle

Saathi explains a planned surgery in Hindi and asks the patient to say it back, so the surgeon knows what to go over before consent.
Saathi reads back what it heard, explains again only the points that were missed, and saves the patient's questions for the surgeon.
The surgeon gets a short summary: what to discuss, the questions, and what was covered.

Status: work in progress for Round 2. Built so far: the start screen, the setup strip, the session API and the keyword check. The talk and demo screens are being built.

## Run it

You need Docker with Compose 2.24 or newer. No keys and no `.env` file are needed.

```sh
docker compose up
```

Then open http://localhost:8740.

If port 8740 is taken, pick another one:

```sh
HSP_PORT=8090 docker compose up
```

In PowerShell:

```powershell
$env:HSP_PORT=8090; docker compose up
```

`HSP_PORT` can also go in `.env`. Inside the container, `PORT` and `DATA_DIR` are set by the image.

Data lives in the `hsp-data` volume. `docker compose down -v` removes it.

## Keys are optional

With nothing set, the app runs in keyless mode. To turn on Sarvam, copy `.env.example` to `.env` and paste your key after `SARVAM_API_KEY=`. Left blank, the app stays keyless.

The setup strip on the start screen shows what each feature uses:

| Feature          | Without a key         | With `SARVAM_API_KEY` |
| ---------------- | --------------------- | --------------------- |
| Saathi's voice   | Off                   | Sarvam text to speech |
| Listening        | Off                   | Sarvam speech to text |
| Teach-back check | A basic keyword check | Sarvam's model        |

The key stays on the server. The browser only learns whether each feature is on.

Other optional value: `SESSION_TTL_DAYS` (default 7, up to 365, after which sessions are deleted). The server stops at startup if it is not a positive number.

## Develop

Node 24.12 or newer (the Docker image uses 26.13.1). The server is TypeScript run directly by Node, with no build step.

```sh
npm install
npm run build && npm start     # http://localhost:8740
npm run dev                    # Vite on :5173, with /api sent to :8740
npm run verify                 # typecheck, lint, test, build, guard
```

## Versions

| Package                   | Version             |
| ------------------------- | ------------------- |
| Node (Docker)             | 26.13.1 trixie-slim |
| React, React DOM          | 19.3.1              |
| React Router              | 8.5.1               |
| Vite                      | 8.3.8               |
| Tailwind CSS              | 4.3.5               |
| TypeScript                | 6.0.3               |
| Hono, @hono/node-server   | 4.13.18, 2.1.8      |
| better-sqlite3            | 13.1.1              |
| zod                       | 4.6.7               |
| Vitest                    | 5.1.0               |
| ESLint, typescript-eslint | 10.15.0, 8.72.2     |
| Prettier                  | 3.10.1              |

Demo data only. This prepares the consent conversation. It is not consent. Not for emergencies.
