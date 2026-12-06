# Haan Se Pehle

Saathi explains a planned surgery in Hindi, Telugu or English and asks the patient to say each part back in their own words, so the surgeon knows what to go over before the consent talk.
Saathi explains again only the points that were missed and saves the patient's questions for the surgeon.
The surgeon gets a short summary: what to discuss, the questions, and what was covered.

## What is built

- **Hospital (counselor, Sunita R.)**: the Operations list and Procedures (upload an English consent sheet, pick the operation's doctor, see the cost, generate each language, review every line against the master and its back-translation, then make it live), and the counselor desk (make a patient's session, read out the 6-digit code, send the link on WhatsApp, start it assisted on this device). Both lists filter by department.
- **Patient (Ramesh Kumar, 58)**: opens the link on a phone, enters the code, picks a language and a voice, answers the recording question, says who they are, then says each part back. Saathi explains again only what was missed, saves every question for the surgeon, and offers "Not what I said", "Stop recording" and tap buttons when it cannot hear. The end screen shows what was covered and what the surgeon will go over.
- **Surgeons, one per department (Dr. Mehta, General surgery; Dr. Iyer, Cardiac; Dr. Rao, Neuro; Dr. Khan, Orthopedics; Dr. Reddy, Gynecology)**: each operation has one doctor, who alone keeps or edits its lines, and a line held for review goes only to that doctor. The record with what to discuss first, a timestamped transcript and the clips, the in-person re-check of each open point, "Answered in person" for each question, both signatures, Close, the closed record with print and PDF, and Verify, which recomputes every step's hash.
- **The 3-step demo** at `/demo`: the real screens of all three roles, scripted, with Ramesh's own voice, in Hindi, Telugu or English, about 5 minutes. No microphone, no key and no Sarvam spend.
- **Try it as a patient** on the home page makes a demo session you can talk to or type into.

Saathi gets the patient ready for the consent talk. The surgeon takes consent in person. The hospital consent form is signed separately.

Example consent sheets are in `content/`: hernia repair, coronary angioplasty, spine disc surgery, knee replacement and planned C-section. They are written from public patient information plus the consent points in the Delhi surgery SOP (2016) and the RML Hospital consent forms (2024), and need hospital review before any patient sees them.

## Run it

You need Docker with Compose 2.24 or newer. No keys and no `.env` file are needed.

```sh
docker compose up --build
```

Then open http://localhost:8740 and press **Watch the 3-step demo**, or sign in as staff.

**Staff sign-in**: pick Sunita R. (counselor) or a surgeon, listed by department. Every demo account uses PIN **2026**. It is public, so a PIN that does not match never locks anyone out. With a hospital's own PIN, five PINs that do not match lock that person out for 5 minutes.

If port 8740 is taken, pick another one:

```sh
HSP_PORT=8090 docker compose up --build
```

In PowerShell:

```powershell
$env:HSP_PORT=8090; docker compose up --build
```

**Data** (sessions, records, generated scripts and clips) lives in the `hsp-data` volume and survives a restart. `docker compose down -v` deletes it; the staff, the gallbladder script and the hernia example are seeded again on the next start.

## Keyless or keyed

With nothing set, the app runs keyless and every screen works:

| Feature                  | Keyless                                 | With `SARVAM_API_KEY`                                                                                                                   |
| ------------------------ | --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Listening to the patient | The browser's own speech, or typing     | Sarvam speech to text                                                                                                                   |
| Say-back check           | A keyword check                         | The keyword check, plus Sarvam's model for points it quotes from the patient's own words; an English line from Sarvam's translate model |
| "Try it as a patient"    | The keyword check                       | The keyword check, or the real check after "Use the real check"                                                                         |
| Saathi's voice           | Stored clips in `public/audio`          | The same stored clips                                                                                                                   |
| Procedures: Generate     | "Key not set"; the hernia example works | Script, translations, checks and clips                                                                                                  |
| The 3-step demo          | Works, never calls Sarvam               | Same                                                                                                                                    |

To turn Sarvam on, copy `.env.example` to `.env` and paste the key after `SARVAM_API_KEY=`. The key stays on the server. Staff see what each feature runs on in the Setup card on the counselor desk.

Other optional values (the server stops at startup if one is not valid):

- `PROCEDURE_RUN_CAP_RUPEES` (default 150, up to 5000): the most one Procedures generation run may spend. The cost shows before anything is spent, and a run stops before it would go over the cap.
- `SARVAM_DAILY_CALLS` (default 240): Sarvam calls a day from patient links; after that, listening falls back to the browser. A spoken Hindi or Telugu answer costs 3 calls (speech to text, the check and the English line for the surgeon), a spoken English answer or a typed Hindi or Telugu one 2, so 240 is about 80 spoken answers a day.
- `DEMO_SESSION_CALLS` (default 20): Sarvam calls one "Try it as a patient" session may spend, about one spoken conversation. After that, the demo falls back to the browser and the keyword check.
- `DEMO_DAILY_CALLS` (default 100): Sarvam calls every demo session together may spend in a day, so the rest of `SARVAM_DAILY_CALLS` stays for real patients. `SARVAM_DAILY_CALLS` still caps the whole day, so raise it too if demos should get more.
- `SESSION_TTL_DAYS` (default 7, up to 365): an open session is deleted after this. A closed session is the record and is kept.
- `HOSPITAL_NAME` (default City Hospital): shown in the staff top bar.
- `STAFF_DEMO_PIN` (default 2026, 4 to 8 digits): the staff PIN, set only when the data volume is first created. Demo mode follows the PIN stored on the volume: while it is 2026, the sign-in page shows it and there is no lock; with any other PIN, the page does not show it and five misses lock that person out for 5 minutes.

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

Demo data only: City Hospital, Sunita R., Dr. Mehta, Dr. Iyer, Dr. Rao, Dr. Khan, Dr. Reddy and Ramesh Kumar are fictional. Not for emergencies.
