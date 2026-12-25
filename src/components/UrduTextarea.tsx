import { forwardRef, useEffect, useImperativeHandle, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ArrowBigUp, CornerDownLeft, Delete, Keyboard } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea, type TextareaProps } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { isUrduSign, URDU_DIGITS, URDU_MARKS, URDU_ROWS, urduFor } from "@/lib/urduKeyboard";

interface Props extends TextareaProps {
  /** Ready-made text offered on the keyboard (the meeting's date, day…). */
  inserts?: { label: string; text: string }[];
  /** For text that may be in either language (a venue): typing starts in English, and the text runs
   *  from the side its language does. Without it the box is for Urdu. */
  bilingual?: boolean;
}

/**
 * A text box for Urdu, for people without an Urdu keyboard: the English keys type Urdu by sound
 * (lib/urduKeyboard.ts) while "اردو" is chosen, and an on-screen keyboard opens under the box.
 */
const UrduTextarea = forwardRef<HTMLTextAreaElement, Props>(({ inserts = [], bilingual = false, className, onKeyDown, onFocus, ...props }, ref) => {
  const box = useRef<HTMLTextAreaElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const visited = useRef(false);
  const [urdu, setUrdu] = useState(!bilingual);
  const [open, setOpen] = useState(false);
  const [shift, setShift] = useState(false);
  useImperativeHandle(ref, () => box.current as HTMLTextAreaElement);

  // The box is shorter while the keyboard is open, and both are brought into view, so what is being
  // written can be seen above the keys.
  useEffect(() => {
    if (open) root.current?.scrollIntoView({ block: "center" });
  }, [open]);

  // execCommand is what keeps Ctrl+Z working and fires the box's own input event, so the form sees
  // the change as if it had been typed. Until the box has been clicked, text goes at its end.
  const edit = (command: "insertText" | "delete", text?: string) => {
    const el = box.current;
    if (!el) return;
    if (!visited.current) el.setSelectionRange(el.value.length, el.value.length);
    el.focus();
    document.execCommand(command, false, text);
  };

  const toggleKeyboard = () => {
    if (!open) setUrdu(true);
    setOpen(!open);
  };

  const press = (text: string) => {
    edit("insertText", text);
    setShift(false);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    onKeyDown?.(e);
    if (!urdu || e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || e.nativeEvent.isComposing) return;
    const text = urduFor(e.key, e.shiftKey);
    if (text === null) return;
    e.preventDefault();
    edit("insertText", text);
  };

  return (
    <div ref={root} className="flex flex-col gap-2">
      <Textarea
        ref={box}
        dir={!bilingual ? "rtl" : props.value ? "auto" : urdu ? "rtl" : "ltr"}
        lang={bilingual ? undefined : "ur"}
        className={cn(!bilingual && "urdu", className, open && "!max-h-44 !min-h-0 resize-none")}
        onKeyDown={handleKeyDown}
        onFocus={(e) => { visited.current = true; onFocus?.(e); }}
        {...props}
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Typing language" className="inline-flex overflow-hidden rounded-sm border border-border">
            {([[true, "اردو", "Urdu"], [false, "English", "English"]] as const).map(([value, label, name]) => (
              <button
                key={name}
                type="button"
                aria-pressed={urdu === value}
                aria-label={`Type in ${name}`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setUrdu(value)}
                className={cn(
                  "h-7 px-3 text-body-sm transition-colors duration-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                  value && "urdu",
                  urdu === value ? "bg-tone-fill font-semibold text-white" : "bg-card text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                {label}
              </button>
            ))}
          </div>
          <span className="text-body-sm text-muted-foreground">
            {urdu ? "Your keys type Urdu by sound: b ب, t ت, Shift+T ٹ" : "Your keys type as usual"}
          </span>
        </div>
        <Button type="button" variant="outline" size="sm" aria-expanded={open} onMouseDown={(e) => e.preventDefault()} onClick={toggleKeyboard}>
          <Keyboard /> {open ? "Hide keyboard" : "Urdu keyboard"}
        </Button>
      </div>

      {open && (
        <div
          role="group"
          aria-label="Urdu keyboard"
          dir="ltr"
          // Pressing a key leaves the cursor (and any selected text) in the box.
          onMouseDown={(e) => e.preventDefault()}
          className="flex flex-col gap-1 rounded border border-border bg-muted/50 p-2"
        >
          {inserts.length > 0 && (
            <div className="mb-1 flex flex-wrap items-center gap-1.5">
              {inserts.map((x) => (
                <button key={x.label} type="button" tabIndex={-1} onClick={() => press(x.text)} title={`Insert the ${x.label.toLowerCase()}`} className={cn(KEY, "h-7 max-w-60 gap-1.5 px-2")}>
                  <span className="text-label-sm text-muted-foreground">{x.label}</span>
                  <span className="urdu truncate text-sm" dir="auto">{x.text}</span>
                </button>
              ))}
            </div>
          )}
          <Row>
            {URDU_DIGITS.map((d) => <Key key={d} char={d} onPress={press} />)}
            <Wide label="Backspace" onClick={() => edit("delete")}><Delete className="h-4 w-4" /></Wide>
          </Row>
          {URDU_ROWS.map((row, i) => (
            <Row key={i}>
              {i === 2 && <Wide label="Shift" pressed={shift} onClick={() => setShift((s) => !s)}><ArrowBigUp className="h-4 w-4" /> Shift</Wide>}
              {row.map((x) => (
                <Key key={x.key} char={(shift && x.shift) || x.urdu} other={shift ? undefined : x.shift} hint={x.key.toUpperCase()} onPress={press} />
              ))}
              {i === 2 && <Wide label="New line" onClick={() => press("\n")}><CornerDownLeft className="h-4 w-4" /></Wide>}
            </Row>
          ))}
          <Row>
            {URDU_MARKS.slice(0, 5).map((m) => <Key key={m.char} char={m.char} hint={m.key} onPress={press} />)}
            <button type="button" tabIndex={-1} onClick={() => press(" ")} className={cn(KEY, "h-10 min-w-24 flex-[3] text-label-sm text-muted-foreground")}>Space</button>
            {URDU_MARKS.slice(5).map((m) => <Key key={m.char} char={m.char} hint={m.key} onPress={press} />)}
          </Row>
        </div>
      )}
    </div>
  );
});
UrduTextarea.displayName = "UrduTextarea";

const KEY =
  "relative inline-flex items-center justify-center rounded-sm border border-border bg-card text-foreground transition-colors duration-100 hover:border-tone hover:bg-tone-soft active:bg-tone-soft";

const Row = ({ children }: { children: ReactNode }) => <div className="flex justify-center gap-1">{children}</div>;

// A vowel sign is drawn on a tatweel, so it can be seen.
const shown = (char: string) => (isUrduSign(char) ? `ـ${char}` : char);

/** One letter: in its corners the letter Shift gives, and the English key that types it. */
function Key({ char, other, hint, onPress }: { char: string; other?: string; hint?: string; onPress: (char: string) => void }) {
  return (
    <button type="button" tabIndex={-1} aria-label={char} onClick={() => onPress(char)} className={cn(KEY, "h-10 min-w-0 max-w-14 flex-1")}>
      <span className="urdu-key text-lg leading-none" dir="rtl">{shown(char)}</span>
      {other && <span className="urdu-key absolute right-1 top-0.5 text-xs leading-none text-tone" dir="rtl">{shown(other)}</span>}
      {hint && <span className="absolute bottom-0.5 left-1 text-[10px] leading-none text-muted-foreground">{hint}</span>}
    </button>
  );
}

function Wide({ label, pressed, onClick, children }: { label: string; pressed?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-label={label}
      aria-pressed={pressed}
      title={label}
      onClick={onClick}
      className={cn(KEY, "h-10 min-w-14 gap-1 px-2 text-label-sm", pressed && "border-tone bg-tone-fill text-white hover:bg-tone-fill")}
    >
      {children}
    </button>
  );
}

export default UrduTextarea;
