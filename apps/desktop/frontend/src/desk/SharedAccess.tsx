import { useState } from "react";
import type { Server } from "../api";
import type { Result } from "./api";
import { fill, messages, methodsCopy } from "./strings";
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
export function SharedAccess({ result, servers, language }: { result: Result | null; /** The servers that the access can be for. */ servers: Server[]; language: Language }) {
  const t = messages(language);
  // An interrupted deploy: the server can have the new keys or ports, and a link has the former ones.
  const uncertain = servers.filter((server) => server.enabled && server.deploy === "unknown" && server.waitsFor?.length).map((server) => server.name);
  return (
    <>
      {(result?.qrData || result?.content) && uncertain.length > 0 && (
        <p className="desk-alert warn" role="status">{fill(methodsCopy(language).linkUncertain, { names: uncertain.join(", ") })}</p>
      )}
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
