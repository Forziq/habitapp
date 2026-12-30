// Writes the iPhone shortcuts Settings offers to public/shortcuts. Only runs on a Mac, whose `shortcuts sign`
// makes files anyone can add. Run it again when an API route they use changes: npx tsx scripts/build-shortcuts.ts
// ONLY=bedtime writes just that one. Signing asks Apple's servers, so a time-out only means: try again.
// To try them against another server: ... <folder> <server's address> <token>, which fills the token in.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { IPHONE_SHORTCUTS, type IphoneShortcut } from "../src/lib/iphone-shortcuts";

const [folder = "public/shortcuts", server = "https://habit.egorgrigorciuc.dev", testToken] = process.argv.slice(2);

type Plain = string | number | boolean | Plain[] | { [key: string]: Plain };
type Action = { id: string; is: string; with: { [key: string]: Plain } };
/** What an action gave, for a later one to use. */
type Output = { OutputUUID: string; OutputName: string; Type: "ActionOutput" };

// Property list -----------------------------------------------------------------------------

const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function xml(value: Plain): string {
  if (typeof value === "string") return `<string>${escape(value)}</string>`;
  if (typeof value === "number") return `<integer>${value}</integer>`;
  if (typeof value === "boolean") return value ? "<true/>" : "<false/>";
  if (Array.isArray(value)) return `<array>${value.map(xml).join("")}</array>`;
  return `<dict>${Object.entries(value).map(([key, inner]) => `<key>${escape(key)}</key>${xml(inner)}`).join("")}</dict>`;
}

// Values ------------------------------------------------------------------------------------

/** Text with outputs in it: text`Bearer ${token}`. */
function text(parts: TemplateStringsArray, ...outputs: Output[]): Plain {
  let string = parts[0];
  const attachmentsByRange: { [range: string]: Plain } = {};
  outputs.forEach((output, index) => {
    attachmentsByRange[`{${string.length}, 1}`] = output;
    string += `\ufffc${parts[index + 1]}`;
  });
  return { Value: { string, attachmentsByRange }, WFSerializationType: "WFTextTokenString" };
}
/** The one a "Repeat with each" is at. */
const REPEAT_ITEM = { Type: "Variable", VariableName: "Repeat Item" } as const;
const whole = (output: Output | typeof REPEAT_ITEM): Plain => ({ Value: output, WFSerializationType: "WFTextTokenAttachment" });

const TEXT_FIELD = 0;
const NUMBER_FIELD = 3;
const fields = (items: { key: string; value: Plain; type?: number }[]): Plain => ({
  Value: { WFDictionaryFieldValueItems: items.map(({ key, value, type = TEXT_FIELD }) => ({ WFItemType: type, WFKey: text([key] as unknown as TemplateStringsArray), WFValue: value })) },
  WFSerializationType: "WFDictionaryFieldValue",
});

// Actions -----------------------------------------------------------------------------------

class Builder {
  readonly actions: Action[] = [];
  private readonly token: Output;

  constructor() {
    // First, so the question about it when the shortcut is added is about action 0.
    this.token = this.add("gettext", { WFTextActionText: testToken ?? "" }, "Text");
  }

  add(is: string, parameters: { [key: string]: Plain }, name = ""): Output {
    const id = randomUUID().toUpperCase();
    this.actions.push({ id, is: is.startsWith("com.") ? is : `is.workflow.actions.${is}`, with: parameters });
    return { OutputUUID: id, OutputName: name, Type: "ActionOutput" };
  }

  /** sentence: asks for words to read out instead of JSON. */
  call(route: string, { body, sentence = false }: { body?: { key: string; value: Plain; type?: number }[]; sentence?: boolean } = {}): Output {
    return this.add(
      "downloadurl",
      {
        WFURL: `${server}/api/v1${route}`,
        ShowHeaders: true,
        WFHTTPHeaders: fields([
          { key: "Authorization", value: text`Bearer ${this.token}` },
          ...(sentence ? [{ key: "Accept", value: text(["text/plain"] as unknown as TemplateStringsArray) }] : []),
        ]),
        WFHTTPMethod: body ? "POST" : "GET",
        ...(body && { WFHTTPBodyType: "JSON", WFJSONValues: fields(body) }),
      },
      "Contents of URL",
    );
  }

  value(key: string, from: Output | typeof REPEAT_ITEM): Output {
    return this.add("getvalueforkey", { WFInput: whole(from), WFDictionaryKey: key }, "Dictionary Value");
  }

  when(output: Output, condition: { [key: string]: Plain }, then: () => void, otherwise?: () => void): void {
    const group = { GroupingIdentifier: randomUUID().toUpperCase() };
    this.add("conditional", { ...group, WFControlFlowMode: 0, WFInput: { Type: "Variable", Variable: whole(output) }, ...condition });
    then();
    if (otherwise) {
      this.add("conditional", { ...group, WFControlFlowMode: 1 });
      otherwise();
    }
    this.add("conditional", { ...group, WFControlFlowMode: 2 });
  }

  /** Repeats the steps for each item, and gives what the last step gave each time. */
  each(list: Output, steps: () => void): Output {
    const group = { GroupingIdentifier: randomUUID().toUpperCase() };
    this.add("repeat.each", { ...group, WFControlFlowMode: 0, WFInput: whole(list) });
    steps();
    return this.add("repeat.each", { ...group, WFControlFlowMode: 2 }, "Repeat Results");
  }

  show = (output: Output) => this.add("showresult", { Text: text`${output}` });
  notify = (body: Plain) => this.add("notification", { WFNotificationActionBody: body, WFNotificationActionSound: false });
}

const HAS_ANY_VALUE = { WFCondition: 100 };
const ABOVE_ZERO = { WFCondition: 2, WFNumberValue: "0" };

const BUILD: Record<IphoneShortcut["file"], (to: Builder) => void> = {
  "log-habit"(to) {
    const name = to.add("ask", { WFAskActionPrompt: "Which habit?", WFInputType: "Text" }, "Provided Input");
    to.show(to.call("/habits/by-name/log", { body: [{ key: "name", value: text`${name}` }], sentence: true }));
  },
  "add-task"(to) {
    const said = to.add("dictatetext", { WFSpeechLanguage: "en-GB", WFDictateTextStopListening: "After Pause" }, "Dictated Text");
    to.show(to.call("/tasks/quick", { body: [{ key: "text", value: text`${said}` }], sentence: true }));
  },
  "whats-left"(to) {
    to.show(to.call("/today/left", { sentence: true }));
  },
  bedtime(to) {
    const bedtime = to.call("/sleep/bedtime");
    const [first, prompt, choices] = ["alarmTime", "prompt", "choices"].map((key) => to.value(key, bedtime));
    to.when(
      first,
      HAS_ANY_VALUE,
      () => {
        const words = to.each(choices, () => to.value("words", REPEAT_ITEM));
        const picked = to.add("choosefromlist", { WFInput: whole(words), WFChooseFromListActionPrompt: text`${prompt}` }, "Chosen Item");
        // The words start with the time. A dictionary of words and times would come back in any order.
        const alarm = to.add("text.match", { WFMatchTextPattern: "^[0-9]{2}:[0-9]{2}", text: text`${picked}` }, "Matches");
        to.add("com.apple.mobiletimer-framework.MobileTimerIntents.MTCreateAlarmIntent", { name: "Habit", label: "Habit", dateComponents: text`${alarm}` });
        to.call("/sleep/alarm-set", { body: [{ key: "time", value: text`${alarm}` }] });
        to.notify(text`Alarm ${picked}`);
      },
      // Too early: it says when to go to bed instead.
      () => to.show(prompt),
    );
  },
  "send-health"(to) {
    const steps = to.add(
      "filter.health.quantity",
      {
        WFContentItemFilter: {
          Value: {
            WFActionParameterFilterPrefix: 1,
            WFContentPredicateBoundedDate: false,
            WFActionParameterFilterTemplates: [
              { Bounded: true, Operator: 4, Property: "Type", Removable: false, Values: { Enumeration: { Value: "Steps", WFSerializationType: "WFStringSubstitutableState" } } },
              { Bounded: true, Operator: 1002, Property: "Start Date", Removable: false, Values: {} },
            ],
          },
          WFSerializationType: "WFContentPredicateTableTemplate",
        },
      },
      "Health Samples",
    );
    const sum = to.add("statistics", { WFStatisticsOperation: "Sum", Input: whole(steps) }, "Calculation Result");
    // A locked iPhone can't read Health and counts 0 steps: that must not be sent.
    to.when(
      sum,
      ABOVE_ZERO,
      () => to.notify(text`${to.call("/health-sync", { body: [{ key: "steps", value: text`${sum}`, type: NUMBER_FIELD }], sentence: true })}`),
      () => to.notify("No steps to send. Is the iPhone locked?"),
    );
  },
};

function workflow(build: (to: Builder) => void): string {
  const to = new Builder();
  build(to);
  const plist = xml({
    WFWorkflowActions: to.actions.map(({ id, is, with: parameters }) => ({ WFWorkflowActionIdentifier: is, WFWorkflowActionParameters: { ...parameters, ...(!is.endsWith(".conditional") && { UUID: id }) } })),
    WFWorkflowImportQuestions: testToken
      ? []
      : [{ ActionIndex: 0, Category: "Parameter", ParameterKey: "WFTextActionText", DefaultValue: "", Text: "Paste your token. It’s copied already if you pressed “Copy a token” in Life OS." }],
    WFWorkflowClientVersion: "2302.0.4",
    WFWorkflowMinimumClientVersion: 900,
    WFWorkflowMinimumClientVersionString: "900",
    // The app's blue, and the check mark in a circle.
    WFWorkflowIcon: { WFWorkflowIconStartColor: 463140863, WFWorkflowIconGlyphNumber: 61440 },
    WFWorkflowTypes: [],
    WFWorkflowInputContentItemClasses: [],
    WFWorkflowOutputContentItemClasses: [],
    WFWorkflowHasOutputFallback: false,
  });
  return `<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0">${plist}</plist>`;
}

mkdirSync(folder, { recursive: true });
const work = mkdtempSync(path.join(tmpdir(), "shortcuts-"));
for (const { file, name } of IPHONE_SHORTCUTS.filter((one) => !process.env.ONLY || one.file === process.env.ONLY)) {
  const unsigned = path.join(work, `${file}.shortcut`);
  writeFileSync(unsigned, workflow(BUILD[file]));
  execFileSync("plutil", ["-convert", "binary1", unsigned]);
  execFileSync("shortcuts", ["sign", "--mode", "anyone", "--input", unsigned, "--output", path.join(folder, `${file}.shortcut`)], { stdio: ["ignore", "ignore", "inherit"] });
  console.log(`${name}: ${path.join(folder, `${file}.shortcut`)}`);
}
rmSync(work, { recursive: true });
