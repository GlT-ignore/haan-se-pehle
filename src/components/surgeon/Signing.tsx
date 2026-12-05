import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type PointerEvent,
} from "react";
import { Link } from "react-router";
import type { Language, RecordView } from "../../../shared/schema.ts";
import {
  checkPatientCode,
  closeConversation,
  RefusedError,
} from "../../api.ts";
import { copy } from "../../copy.ts";
import { Icon } from "../Icon.tsx";
import { card, focus, pill } from "../styles.ts";
import { inBoth, timeLabel, whatsAppLink } from "../../whatsapp.ts";
import { Both, clock, firstName } from "./format.tsx";

const text = copy.surgeon;
const CODE_LENGTH = 6;

// The PNG is drawn at a fixed 600 by 200, whatever the screen, so a signature stays a few KB under the 200000
// character cap on the signatures table.
const WIDTH = 600;
const HEIGHT = 200;

export type Stroke = [number, number][];

const POINTS_PER_FRAME = 3;
// Minimum ink length in pad units (a short scribble on the 600-wide pad), so a tap or dot is not a signature.
const MIN_INK_LENGTH = 80;

function startPen(pen: CanvasRenderingContext2D) {
  pen.lineWidth = 3;
  pen.lineCap = "round";
  pen.lineJoin = "round";
  pen.strokeStyle = "#1b1a18";
}

export function SignaturePad({
  name,
  language,
  disabled,
  waiting,
  autograph,
  onChange,
}: {
  name: string;
  language: Language;
  disabled: boolean;
  waiting: string | undefined;
  autograph?: Stroke[];
  onChange: (image: string | undefined) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  // The pointer that draws: a second finger or a palm on the pad is ignored until it lifts.
  const drawing = useRef<number>(undefined);
  const last = useRef<{ x: number; y: number }>(undefined);
  const inkLength = useRef(0);
  // A stroke counts toward the minimum only once it ends with a lift, so a cancelled one adds nothing.
  const strokeLength = useRef(0);
  const [inked, setInked] = useState(false);
  const [signedAt, setSignedAt] = useState<string | undefined>();
  const changed = useRef(onChange);

  useEffect(() => {
    changed.current = onChange;
  });

  useEffect(() => {
    const pen = canvas.current?.getContext("2d");
    if (!autograph || !pen || !canvas.current) return;
    const element = canvas.current;
    startPen(pen);
    let stroke = 0;
    let at = 0;
    let frame = 0;
    const draw = () => {
      for (let n = 0; n < POINTS_PER_FRAME; n += 1) {
        const line = autograph[stroke];
        if (!line) {
          setSignedAt(new Date().toISOString());
          changed.current(element.toDataURL("image/png"));
          return;
        }
        const [x, y] = line[at] ?? [0, 0];
        if (at === 0) {
          pen.beginPath();
          pen.moveTo(x, y);
        } else {
          pen.lineTo(x, y);
          pen.stroke();
        }
        at += 1;
        if (at >= line.length) {
          stroke += 1;
          at = 0;
        }
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [autograph]);

  const point = (event: PointerEvent<HTMLCanvasElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const x = ((event.clientX - box.left) * WIDTH) / box.width;
    const y = ((event.clientY - box.top) * HEIGHT) / box.height;
    return x >= 0 && x <= WIDTH && y >= 0 && y <= HEIGHT ? { x, y } : undefined;
  };

  // Only the main button of a mouse draws; a pen or a finger touching the pad is its main button too.
  const down = (event: PointerEvent<HTMLCanvasElement>) => {
    const pen = canvas.current?.getContext("2d");
    const at = point(event);
    if (disabled || !pen || !at || drawing.current !== undefined) return;
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drawing.current = event.pointerId;
    strokeLength.current = 0;
    const { x, y } = at;
    last.current = at;
    setInked(true);
    startPen(pen);
    pen.beginPath();
    pen.moveTo(x, y);
    pen.lineTo(x + 0.1, y);
    pen.stroke();
  };

  const move = (event: PointerEvent<HTMLCanvasElement>) => {
    const pen = canvas.current?.getContext("2d");
    if (drawing.current !== event.pointerId || !pen) return;
    // The captured pointer keeps reporting off the pad: nothing is drawn or counted there, and the line picks up
    // again where it comes back.
    const at = point(event);
    const from = last.current;
    last.current = at;
    if (!at) return;
    if (!from) {
      pen.moveTo(at.x, at.y);
      return;
    }
    strokeLength.current += Math.hypot(at.x - from.x, at.y - from.y);
    pen.lineTo(at.x, at.y);
    pen.stroke();
  };

  const end = (event: PointerEvent<HTMLCanvasElement>, lifted: boolean) => {
    if (drawing.current !== event.pointerId || !canvas.current) return;
    drawing.current = undefined;
    if (lifted) inkLength.current += strokeLength.current;
    strokeLength.current = 0;
    if (inkLength.current < MIN_INK_LENGTH) return;
    setSignedAt(new Date().toISOString());
    onChange(canvas.current.toDataURL("image/png"));
  };

  const clear = () => {
    canvas.current?.getContext("2d")?.clearRect(0, 0, WIDTH, HEIGHT);
    inkLength.current = 0;
    setInked(false);
    setSignedAt(undefined);
    onChange(undefined);
  };

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-2">
      <p className="font-semibold">{name}</p>
      <div
        className={`relative rounded-2xl border ${disabled ? "border-dashed border-ink-3 bg-canvas" : "border-hairline bg-surface"}`}
      >
        <canvas
          ref={canvas}
          width={WIDTH}
          height={HEIGHT}
          aria-label={text.padLabel(name)}
          role="img"
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={(event) => end(event, true)}
          onPointerCancel={(event) => end(event, false)}
          onLostPointerCapture={(event) => end(event, false)}
          className={`block aspect-[3/1] w-full touch-none ${disabled ? "cursor-not-allowed" : "cursor-crosshair"}`}
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-6 bottom-6 border-b border-hairline"
        />
        {!signedAt && !inked && !disabled && (
          <span className="pointer-events-none absolute top-4 left-6 text-ink-3">
            <Both text={text.signHere} language={language} />
          </span>
        )}
      </div>
      <div className="flex items-center justify-between gap-3">
        <p className="text-ink-2">
          {signedAt ? text.signedAt(clock(signedAt)) : (waiting ?? "")}
        </p>
        {(signedAt || inked) && (
          <button
            type="button"
            onClick={clear}
            disabled={disabled}
            className={`cursor-pointer font-semibold underline underline-offset-4 disabled:cursor-default disabled:opacity-50 ${focus}`}
          >
            <Both text={text.clear} language={language} />
          </button>
        )}
      </div>
    </div>
  );
}

function Statement({
  language,
  signedAs,
}: {
  language: Language;
  signedAs: RecordView["session"]["signedAs"];
}) {
  const line = signedAs === "consent" ? text.statement : text.statementTalk;
  return (
    <div className="flex flex-col gap-1">
      {language !== "en" && (
        <p lang={language} className="text-xl font-semibold">
          {line[language]}
        </p>
      )}
      <p className={language === "en" ? "text-xl font-semibold" : "text-lg"}>
        {line.en}
      </p>
    </div>
  );
}

export function patientSigner(record: RecordView): string {
  const s = record.session;
  return s.consentPath !== "self" && s.guardianName
    ? s.guardianName
    : s.patientName;
}

// The server keeps whether the patient's code was entered, so a new code from the counselor shows the box again.
export function CloseCard({
  record,
  token,
  surgeonName,
  autographs,
  onReload,
}: {
  record: RecordView;
  token: string;
  surgeonName: string;
  autographs?: { patient?: Stroke[]; surgeon?: Stroke[] };
  onReload: () => void;
}) {
  const s = record.session;
  const language = s.language;
  const [patient, setPatient] = useState<string | undefined>();
  const [surgeon, setSurgeon] = useState<string | undefined>();
  const [closing, setClosing] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [code, setCode] = useState("");
  const [checking, setChecking] = useState(false);
  const [codeError, setCodeError] = useState<string | undefined>();
  // The tick belongs to the identity check on screen; a later check needs a new tick.
  const [checkedAt, setCheckedAt] = useState<string | undefined>();
  const needsCode = s.signCode === "needed";
  const needsIdentity = s.identity?.matched === false;
  const identityOk = needsIdentity && checkedAt === s.identity?.at;
  const signer = patientSigner(record);
  const open =
    record.parts.some((p) => p.points.some((x) => x.status === "to_discuss")) ||
    record.questions.some((q) => !q.answeredAt);

  const unlock = async (event: FormEvent) => {
    event.preventDefault();
    setChecking(true);
    setCodeError(undefined);
    try {
      await checkPatientCode(token, code);
      setCode("");
      onReload();
    } catch (err) {
      console.error("Could not check the patient's code", err);
      setCodeError(err instanceof RefusedError ? err.message : text.saveError);
      setCode("");
    } finally {
      setChecking(false);
    }
  };

  const close = async () => {
    if (!patient || !surgeon) return;
    setClosing(true);
    setError(undefined);
    try {
      await closeConversation(token, {
        patient,
        surgeon,
        identityChecked: identityOk || undefined,
      });
      onReload();
    } catch (err) {
      console.error("Could not close the conversation", err);
      setError(err instanceof RefusedError ? err.message : text.saveError);
      setClosing(false);
      // A refusal can come from a change made elsewhere (a new code, an identity check), so the card reads it again.
      if (err instanceof RefusedError) onReload();
    }
  };

  let hint = "";
  if (open) hint = text.openFirst;
  else if (needsIdentity && !identityOk) hint = text.identityFirst;
  else if (!needsCode && (!patient || !surgeon)) hint = text.bothSignFirst;

  return (
    <section className={`${card} gap-5 p-5 lg:p-8`} id="close">
      <h2 className="flex flex-wrap items-baseline gap-x-2">
        <span className="text-xl font-semibold">{text.closeTitle.en}</span>
        {language !== "en" && (
          <span lang={language} className="text-ink-2">
            {text.closeTitle[language]}
          </span>
        )}
        <span className="text-ink-2">· {text.bothSign}</span>
      </h2>
      <Statement language={language} signedAs={s.signedAs} />
      <p className="text-ink-2">
        {text.signOrder(firstName(signer), surgeonName)}
      </p>
      {needsIdentity && (
        <label className="flex items-start gap-3 rounded-2xl bg-ramesh-tint p-4">
          <input
            type="checkbox"
            checked={identityOk}
            disabled={closing}
            onChange={(e) =>
              setCheckedAt(e.target.checked ? s.identity?.at : undefined)
            }
            className={`mt-1 size-5 shrink-0 accent-ramesh ${focus}`}
          />
          <span className="font-semibold">{text.identityCheck}</span>
        </label>
      )}
      {needsCode && (
        <form
          data-patient-code
          onSubmit={(event) => void unlock(event)}
          className="flex flex-col gap-2"
          noValidate
        >
          <label htmlFor="patient-sign-code">
            <Both text={text.patientCodeLead} language={language} />
          </label>
          <div className="flex flex-wrap items-center gap-3">
            {/* One real input under six boxes, so typing, paste and the phone's code suggestion all work. */}
            <div className="relative rounded-xl focus-within:outline-2 focus-within:outline-offset-4 focus-within:outline-saathi">
              <div aria-hidden="true" className="flex gap-2">
                {Array.from({ length: CODE_LENGTH }, (_, i) => (
                  <span
                    key={i}
                    className={`flex h-15 w-12 items-center justify-center rounded-xl border-[1.5px] bg-surface text-2xl ${i === code.length ? "border-ink" : "border-hairline"}`}
                  >
                    {code[i] ? "•" : ""}
                  </span>
                ))}
              </div>
              <input
                id="patient-sign-code"
                inputMode="numeric"
                autoComplete="one-time-code"
                value={code}
                readOnly={checking}
                onChange={(e) =>
                  setCode(
                    e.target.value.replace(/\D/g, "").slice(0, CODE_LENGTH),
                  )
                }
                className="absolute inset-0 h-full w-full cursor-text opacity-0"
              />
            </div>
            <button
              type="submit"
              data-tour="patient-code"
              disabled={checking || code.length !== CODE_LENGTH}
              className={`${pill.secondary} disabled:cursor-default disabled:opacity-60`}
            >
              <Both text={text.patientCodeUnlock} language={language} />
            </button>
          </div>
          {s.demoCode && (
            <p className="text-ink-2">{text.demoCode(s.demoCode)}</p>
          )}
          {codeError && (
            <p role="alert" className="text-ramesh">
              {codeError}
            </p>
          )}
        </form>
      )}
      {s.signCode === "entered" && (
        <p role="status" className="font-semibold text-saathi">
          {text.patientCodeOk(firstName(signer))}
        </p>
      )}
      <div className="flex flex-col gap-5 md:flex-row">
        <SignaturePad
          name={signer}
          language={language}
          disabled={needsCode || closing}
          waiting={needsCode ? text.codeFirst : undefined}
          autograph={needsCode ? undefined : autographs?.patient}
          onChange={(image) => {
            setPatient(image);
            if (!image) setSurgeon(undefined);
          }}
        />
        {/* The surgeon signs after the patient, so clearing the patient's pad starts the surgeon's again too. */}
        <SignaturePad
          key={patient ? "patient-signed" : "patient-waiting"}
          name={surgeonName}
          language={language}
          disabled={!patient || closing}
          waiting={patient ? undefined : text.waitingFor(firstName(signer))}
          autograph={patient ? autographs?.surgeon : undefined}
          onChange={setSurgeon}
        />
      </div>
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:gap-5">
        <button
          type="button"
          disabled={
            !patient ||
            !surgeon ||
            open ||
            closing ||
            needsCode ||
            (needsIdentity && !identityOk)
          }
          onClick={() => void close()}
          data-tour="close"
          className={`${pill.primary} self-start whitespace-nowrap`}
        >
          <Icon name="arrow" />
          {closing ? (
            text.closing
          ) : (
            <Both text={text.closeButton} language={language} />
          )}
        </button>
        <p className="text-ink-2">{text.formSeparately}</p>
      </div>
      {hint && <p className="font-semibold text-ink-2">{hint}</p>}
      {error && (
        <p role="alert" className="text-ramesh">
          {error}
        </p>
      )}
    </section>
  );
}

export function ClosedCard({
  record,
  token,
}: {
  record: RecordView;
  token: string;
}) {
  const s = record.session;
  const { language, closedAt, closedBy, confirm } = s;
  const print = (mode: string) => `/record/${token}/print?${mode}=1`;
  // The same confirmation the counselor sends; it says the talk took place, never that consent was given.
  const confirmation =
    confirm &&
    closedAt &&
    whatsAppLink(
      confirm.phone,
      inBoth(
        copy.counselor.confirmationMessage({
          name:
            s.consentPath === "self"
              ? firstName(s.patientName)
              : (s.guardianName ?? firstName(s.patientName)),
          hospital: record.hospital,
          surgeon: closedBy ?? s.surgeon ?? "",
          time: timeLabel(closedAt),
          id: s.id,
          link: `${window.location.origin}/s/${confirm.patientToken}`,
        }),
        language,
      ),
    );
  return (
    <section className={`${card} gap-5 p-5 lg:p-8`}>
      <h2 className="flex flex-wrap items-baseline gap-x-2">
        <span className="text-xl font-semibold">{text.closedTitle.en}</span>
        {language !== "en" && (
          <span lang={language} className="text-ink-2">
            {text.closedTitle[language]}
          </span>
        )}
        <span className="text-ink-2">· {text.readOnly}</span>
      </h2>
      {closedAt && (
        <p className="text-ink-2">
          {text.closedBy(closedBy ?? "", clock(closedAt))}
        </p>
      )}
      <Statement language={language} signedAs={s.signedAs} />
      <div className="flex flex-col gap-5 md:flex-row">
        {record.signatures.map((s) => (
          <figure key={s.signer} className="flex min-w-0 flex-1 flex-col gap-2">
            <figcaption className="font-semibold">{s.signerName}</figcaption>
            <img
              src={s.image}
              alt={text.padLabel(s.signerName)}
              className="aspect-[3/1] w-full rounded-2xl border border-hairline bg-surface"
            />
            <p className="text-ink-2">{text.signedAt(clock(s.at))}</p>
          </figure>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <a
          href={print("pdf")}
          target="_blank"
          rel="noreferrer"
          className={pill.primary}
        >
          <Icon name="arrow" />
          <Both text={text.downloadPdf} language={language} />
        </a>
        <a
          href={print("print")}
          target="_blank"
          rel="noreferrer"
          className={pill.secondary}
        >
          <Both text={text.print} language={language} />
        </a>
        {confirmation && (
          <a
            href={confirmation}
            target="_blank"
            rel="noopener"
            data-tour="confirmation"
            className={pill.secondary}
          >
            <Icon name="arrow" />
            {copy.counselor.sendConfirmation}
          </a>
        )}
        <Link
          to={`/verify/${token}`}
          className={`font-semibold underline underline-offset-4 ${focus}`}
        >
          {text.verify}
        </Link>
      </div>
    </section>
  );
}
