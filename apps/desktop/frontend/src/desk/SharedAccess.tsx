import { useState } from "react";
import type { Result } from "./api";
import { messages } from "./strings";
import type { Language } from "./strings";

/** A button that says when the text is in the clipboard. */
export function CopyButton({ text, label, language, primary = false }: { text: string; label?: string; language: Language; primary?: boolean }) {
  const t = messages(language);
  const [copied, setCopied] = useState("");
  return (
    <button type="button" className={`button ${primary ? "primary" : ""}`} onClick={() => {
      navigator.clipboard.writeText(text).then(() => setCopied(text)).catch(() => {});
    }}>
      {copied === text ? t.copied : label ?? t.copy}
    </button>
  );
}

/** The QR code and the link or the code that gives access. */
export function SharedAccess({ result, language }: { result: Result | null; language: Language }) {
  const t = messages(language);
  return (
    <>
      {result?.qrData && <img className="desk-qr" src={result.qrData} alt={t.qr} />}
      {result?.content && (
        <>
          <p>{t.sensitive}</p>
          <textarea readOnly value={result.content} aria-label={t.share} />
          <CopyButton text={result.content} language={language} />
        </>
      )}
    </>
  );
}
