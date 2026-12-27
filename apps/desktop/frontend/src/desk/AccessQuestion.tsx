import { useState } from "react";
import type { Plan, PlanAccess } from "./api";
import { AccessPreview } from "./AccessPreview";
import { movesPeople } from "./peopleModel";
import { peopleCopy } from "./strings";
import type { Language } from "./strings";

export interface Asked {
  access: PlanAccess;
  answer: (yes: boolean) => void;
}

/** Stops a row of steps before one that changes who can use which server, until the person says yes. */
export function useAccessQuestion() {
  const [asked, setAsked] = useState<Asked | null>(null);
  async function confirm({ access }: Plan): Promise<void> {
    if (!access || !movesPeople(access)) return;
    const yes = await new Promise<boolean>((resolve) => setAsked({ access, answer: resolve }));
    setAsked(null);
    if (!yes) throw new Error("ACCESS_NOT_CONFIRMED");
  }
  return { asked, confirm };
}

export function AccessQuestion({ asked, language }: { asked: Asked; language: Language }) {
  const c = peopleCopy(language);
  const [sure, setSure] = useState(false);
  return (
    <section className="desk-form desk-access-question" aria-label={c.moves}>
      <h3>{c.moves}</h3>
      <AccessPreview access={asked.access} language={language} />
      <label className="desk-check">
        <input type="checkbox" checked={sure} onChange={(event) => setSure(event.target.checked)} />
        {c.sureMoves}
      </label>
      <div className="desk-access-answer">
        <button type="button" className="button" onClick={() => asked.answer(false)}>{c.stopHere}</button>
        <button type="button" className="button primary" disabled={!sure} onClick={() => asked.answer(true)}>{c.goOnNow}</button>
      </div>
    </section>
  );
}
