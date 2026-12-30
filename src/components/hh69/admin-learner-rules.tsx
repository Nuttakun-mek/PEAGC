import { hh69CheckRow, hh69CheckboxClass } from "@/components/hh69/admin-ui";
import { fieldHint, fieldInputClass, fieldLabel } from "@/components/ui/styles";
import { hh69AdminRoundLabel } from "@/lib/hh69/admin";
import {
  hasMovePair,
  type LoadedLearnerRules,
  MAX_MOVE_SET,
  moveScopes,
  moveSetField,
  type RuleNumber,
  ruleNumbers,
  type RuleRound,
  type RuleSwitch,
} from "@/lib/hh69/learner-rules";
import { hh69OrderRounds } from "@/lib/hh69/series";
import type { MoveScope } from "@/lib/hh69/self-service";

const fieldset = "grid min-w-0 gap-4 rounded-lg border border-line p-4";
const legend = "px-1 text-sm font-semibold text-ink";
const rowHint = "block text-xs font-normal text-ink-subtle";

const switches: { hint: string; key: RuleSwitch; label: string }[] = [
  { hint: "ย้ายไปกลุ่มหรือคาบอื่นที่ยังว่างได้โดยไม่ต้องรอเจ้าหน้าที่", key: "self_move_enabled", label: "ย้ายกลุ่มและย้ายคาบเอง" },
  { hint: "ยกเลิกคาบที่จองไว้ได้จนถึงเวลาเริ่มเรียน", key: "self_cancel_enabled", label: "ยกเลิกคาบเอง" },
  {
    hint: "คาบหรือกลุ่มเต็มแล้วเข้าคิวได้ มีที่ว่างเมื่อไรระบบให้คนแรกในคิว คิวของกลุ่มใช้ได้เมื่อเปิดย้ายเองด้วย ถ้าเปิดข้อนี้ข้อเดียว ผู้เรียนยังเลือกคาบที่ว่างเองได้ แต่ย้ายกลุ่มไม่ได้",
    key: "waitlist_enabled",
    label: "รอคิวเมื่อเต็ม",
  },
  {
    hint: "ผู้เรียนทุกกลุ่มในโครงการที่มีสิทธิ์เหลือ ลงคาบสำรองที่ยังว่างได้เอง ใช้สิทธิ์ 1 ครั้ง ยกเลิกแล้วคืนสิทธิ์ตามกติกาด้านล่าง ไม่มีคิวรอ คาบพิเศษยังเป็นเจ้าหน้าที่จัด ผู้สอนเปิดคาบสำรองเองได้เมื่อชมรมเปิดให้ผู้สอนเปิดรอบสอนเอง",
    key: "makeup_self_book_enabled",
    label: "ลงคาบสำรองเอง",
  },
  {
    hint: "เมื่อมีคนยกเลิกแล้วที่ยังว่างหลังให้คิวรอก่อน ระบบแจ้งผู้เรียนที่ลงคาบนั้นได้ (มีสิทธิ์เหลือหรือมีคาบที่ย้ายได้ ไม่ชนคาบอื่น) ในหน้าสมาชิกและบนมือถือ ใครลงก่อนได้ก่อน ผู้เรียนปิดการแจ้งเตือนของตัวเองได้",
    key: "announce_free_places",
    label: "ประกาศที่ว่างเมื่อมีคนยกเลิก",
  },
  {
    hint: "เมื่อผู้สอนหรือเจ้าหน้าที่เปิดคาบสำรองที่ผู้เรียนลงเองได้ ระบบแจ้งผู้เรียนที่ลงได้ทันที แจ้งที่ยังไม่ได้อ่านภายใน 30 นาทีรวมเป็นรายการเดียว มือถือจึงเด้งครั้งเดียว",
    key: "announce_new_classes",
    label: "ประกาศคาบสำรองที่เปิดใหม่",
  },
];

const scopes: Record<MoveScope, { hint: string; label: string }> = {
  chosen: { hint: "กลุ่มที่เจ้าหน้าที่ใส่เลขชุดเดียวกัน", label: "กลุ่มที่เลือกไว้" },
  project: { hint: "กลุ่มใดก็ได้ในโครงการนี้", label: "ทุกกลุ่ม" },
  same_period: { hint: "กลุ่มที่เริ่มวันเดียวกันและเรียนวันเดียวกันของสัปดาห์", label: "ช่วงเดียวกัน" },
};

const timing: { hint: string; key: RuleNumber }[] = [
  { hint: "นับถึงคาบถัดไปของกลุ่มเดิมหรือกลุ่มใหม่ คาบไหนถึงก่อนใช้คาบนั้น ช้ากว่านี้เจ้าหน้าที่ต้องย้ายให้ ถ้าข้อถัดไปตั้งไว้นานกว่า ใช้ข้อถัดไป", key: "move_cutoff_hours" },
  { hint: "ช้ากว่านี้ยังยกเลิกได้แต่ไม่ได้สิทธิ์คืน และย้ายออกจากคาบนั้นเองไม่ได้", key: "cancel_cutoff_hours" },
  { hint: "ใช้กับคนที่รอคิวและคนที่เลือกคาบเอง ใกล้กว่านี้เจ้าหน้าที่จัดที่ว่างเอง", key: "waitlist_auto_hours" },
  { hint: "นับคิวของคาบและคิวของกลุ่มรวมกัน ต่อผู้เรียนหนึ่งคน", key: "max_waits" },
];

function NumberField({ disabled, hint, name, value }: { disabled: boolean; hint: string; name: RuleNumber; value: number }) {
  const { label, max, min, unit } = ruleNumbers[name];
  return (
    <div className="min-w-0">
      <label className={fieldLabel} htmlFor={`rule-${name}`}>
        {label} <span className="sr-only">({unit})</span>
      </label>
      <span className="relative mt-1.5 block w-40">
        <input
          aria-describedby={`rule-${name}-hint`}
          className={`${fieldInputClass("md", { margin: false })} max-w-none pr-14 tabular-nums`}
          defaultValue={value}
          disabled={disabled}
          id={`rule-${name}`}
          inputMode="numeric"
          max={max}
          min={min}
          name={name}
          required
          step={1}
          type="number"
        />
        <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-ink-subtle">
          {unit}
        </span>
      </span>
      <span className={fieldHint} id={`rule-${name}-hint`}>
        {hint} · ใส่ได้ {min}–{max}
      </span>
    </div>
  );
}

function MoveSets({ disabled, rounds }: { disabled: boolean; rounds: RuleRound[] }) {
  if (!rounds.length) return <p className="text-sm text-ink-muted">ยังไม่มีกลุ่มเรียน เพิ่มที่แท็บกลุ่มและผู้เรียนก่อน</p>;
  return (
    <div className="grid gap-2">
      <p className="text-sm font-medium text-ink">ชุดที่ย้ายหากันได้</p>
      <p className="text-sm text-ink-muted">กลุ่มที่ใส่เลขเดียวกันย้ายหากันได้</p>
      <ul className="grid gap-2">
        {hh69OrderRounds(rounds).map((round) => (
          <li className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-canvas px-3 py-2" key={round.id}>
            <label className="min-w-0 text-sm text-ink" htmlFor={`set-${round.id}`}>
              <span className="sr-only">ชุดที่ย้ายหากันได้ของกลุ่ม </span>
              {hh69AdminRoundLabel({ ...round, weekdays: round.weekdays ?? [] })}
            </label>
            <span className="w-32 shrink-0">
              <select className={fieldInputClass("md", { margin: false })} defaultValue={round.move_set ?? ""} disabled={disabled} id={`set-${round.id}`} name={moveSetField(round.id)}>
                <option value="">ไม่ให้ย้าย</option>
                {Array.from({ length: MAX_MOVE_SET }, (_, index) => index + 1).map((set) => (
                  <option key={set} value={set}>
                    ชุด {set}
                  </option>
                ))}
              </select>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Which switches are on, in a few words: the folded section's summary on the settings tab. */
export function hh69LearnerRulesSummary(loaded: LoadedLearnerRules) {
  if (loaded.state !== "ok") return loaded.state === "missing" ? "ฐานข้อมูลยังไม่ได้อัปเดต" : "โหลดไม่สำเร็จ";
  const on = switches.filter(({ key }) => loaded.rules[key]).map(({ label }) => label);
  return on.length ? `เปิด: ${on.join(" · ")}` : "ผู้เรียนทำเองไม่ได้ เจ้าหน้าที่จัดให้ทั้งหมด";
}

/**
 * What learners may do themselves in this project: fields of the settings tab's one form, posted
 * with `rules=1` so the save knows to write them. The set of each group shows as soon as "chosen"
 * is picked (CSS only), and is saved only then.
 */
export function Hh69LearnerRulesFields({ disabled, loaded }: { disabled: boolean; loaded: LoadedLearnerRules }) {
  if (loaded.state !== "ok") {
    return (
      <p className="text-sm text-ink-muted">
        {loaded.state === "missing" ? "ยังตั้งกติกาไม่ได้ เพราะฐานข้อมูลยังไม่ได้อัปเดต แจ้งผู้ดูแลระบบ" : "โหลดกติกาไม่สำเร็จ ลองโหลดหน้าใหม่"}
      </p>
    );
  }
  return (
    <>
      <input name="rules" type="hidden" value="1" />
      <p className="-mt-1 text-sm text-ink-muted">สิ่งที่ผู้เรียนของโครงการนี้ทำเองได้ บันทึกแล้วมีผลทันที</p>

      <fieldset className={fieldset}>
        <legend className={legend}>ผู้เรียนทำเองได้</legend>
        <div className="grid gap-2 lg:grid-cols-3">
          {switches.map(({ hint, key, label }) => (
            <label className={hh69CheckRow} key={key}>
              <input className={hh69CheckboxClass} defaultChecked={loaded.rules[key]} disabled={disabled} name={key} type="checkbox" />
              <span>
                <span className="block">{label}</span>
                <span className={rowHint}>{hint}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className={`${fieldset} group/scope`}>
        <legend className={legend}>ย้ายหรือรอคิวไปกลุ่มไหนได้</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {moveScopes.map((key) => (
            <label className={hh69CheckRow} key={key}>
              <input className={hh69CheckboxClass} defaultChecked={loaded.rules.move_scope === key} disabled={disabled} name="move_scope" required type="radio" value={key} />
              <span>
                <span className="block">{scopes[key].label}</span>
                <span className={rowHint}>{scopes[key].hint}</span>
              </span>
            </label>
          ))}
        </div>
        <div className="hidden gap-3 group-has-[input[value=chosen]:checked]/scope:grid">
          {loaded.rules.move_scope === "chosen" && loaded.rounds.length && !hasMovePair(loaded.rounds) ? (
            <p className="rounded-lg bg-warning-bg px-3 py-2 text-sm text-warning">ยังไม่มีชุดที่มี 2 กลุ่มขึ้นไป ผู้เรียนจึงยังย้ายกลุ่มไม่ได้</p>
          ) : null}
          <MoveSets disabled={disabled} rounds={loaded.rounds} />
        </div>
      </fieldset>

      <fieldset className={fieldset}>
        <legend className={legend}>เวลาและจำนวน</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          {timing.map(({ hint, key }) => (
            <NumberField disabled={disabled} hint={hint} key={key} name={key} value={loaded.rules[key]} />
          ))}
        </div>
      </fieldset>

      <fieldset className={fieldset}>
        <legend className={legend}>การเช็กชื่อ</legend>
        <NumberField
          disabled={disabled}
          hint="เจ้าหน้าที่และผู้สอนเช็กชื่อได้ก่อนเริ่มคาบเท่านี้ ใส่ 0 = เมื่อถึงเวลาเริ่มคาบ"
          name="checkin_open_minutes"
          value={loaded.rules.checkin_open_minutes}
        />
      </fieldset>
      <p className="text-sm text-ink-muted">ปรับไม่ได้: ผู้เรียนต้องเป็นสมาชิกที่ผูกกับใบสมัครแล้ว ไม่เช่นนั้นระบบไม่รู้ว่าเป็นคาบของใคร</p>
    </>
  );
}
