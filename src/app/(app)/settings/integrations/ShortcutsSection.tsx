import { Download } from "lucide-react";
import { buttonClass } from "@/components/Button";
import { IPHONE_SHORTCUTS, importLink, shortcutPath } from "@/lib/iphone-shortcuts";
import { ActionRow, Row, RowLabel, Section } from "../ui";

/** The ready-made shortcuts. Add opens the Shortcuts app, which asks for a token; the file is there if that doesn't open. */
export function ShortcutsSection({ origin, onMakeToken, busy }: { origin: string; onMakeToken: () => void; busy: boolean }) {
  return (
    <Section title="iPhone shortcuts" note="Make a token and copy it. Then add the ones you want: each asks for it once, and one token does for all.">
      <ActionRow label={busy ? "Making a token…" : "Make a token for them"} disabled={busy} onClick={onMakeToken} />
      {IPHONE_SHORTCUTS.map(({ file, name, does }) => (
        <Row key={file}>
          <RowLabel title={name} note={does} />
          <a href={shortcutPath(file)} download={`${name}.shortcut`} aria-label={`Download ${name}`} className={`${buttonClass("ghost", "small")} min-w-11 px-3!`}>
            <Download aria-hidden strokeWidth={1.8} className="size-4.5" />
          </a>
          <a href={importLink(origin, { file, name })} aria-label={`Add ${name}`} className={buttonClass("quiet", "small")}>Add</a>
        </Row>
      ))}
    </Section>
  );
}
