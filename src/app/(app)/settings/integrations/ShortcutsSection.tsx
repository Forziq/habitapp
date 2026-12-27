import { buttonClass } from "@/components/Button";
import { IPHONE_SHORTCUTS, shortcutPath } from "@/lib/iphone-shortcuts";
import { ActionRow, Row, RowLabel, Section } from "../ui";

/** The ready-made shortcuts. Add fetches the file; opened, it asks for a token. */
export function ShortcutsSection({ onMakeToken, busy }: { onMakeToken: () => void; busy: boolean }) {
  return (
    <Section title="iPhone shortcuts" note="Make a token and copy it. Then add the ones you want and open each file: it asks for the token once, and one token does for all.">
      <ActionRow label={busy ? "Making a token…" : "Make a token for them"} disabled={busy} onClick={onMakeToken} />
      {IPHONE_SHORTCUTS.map(({ file, name, does }) => (
        <Row key={file}>
          <RowLabel title={name} note={does} />
          <a href={shortcutPath(file)} download={`${name}.shortcut`} aria-label={`Add ${name}`} className={buttonClass("quiet", "small")}>Add</a>
        </Row>
      ))}
    </Section>
  );
}
