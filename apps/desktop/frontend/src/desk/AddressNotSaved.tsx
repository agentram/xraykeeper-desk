import { newLinkCopy } from "./strings";
import type { Language } from "./strings";

/** The ways that Core names when the workspace does not have the address of a subscription. */
export function AddressNotSaved({ language, onChoose }: { language: Language; onChoose: (way: "code" | "present" | "new") => void }) {
  const c = newLinkCopy(language);
  return (
    <section className="desk-alert warn desk-ways" role="alert" aria-label={c.notSavedTitle}>
      <strong>{c.notSavedTitle}</strong>
      <p>{c.notSaved}</p>
      {([["code", c.wayCode, c.wayCodeHint], ["present", c.wayPresent, c.wayPresentHint], ["new", c.wayFresh, c.wayFreshHint]] as const).map(([way, label, hint]) => (
        <div key={way}>
          <button type="button" className="button" onClick={() => onChoose(way)}>{label}</button>
          <small>{hint}</small>
        </div>
      ))}
    </section>
  );
}
