/* Harness: the slider shadows conversation.input.model, so it must also
 * replay the conversation.input.model.options child slot that the shipped
 * seat would have rendered. advisor-mode's row comes from there. */
const fs = require("fs");
const path = require("path");

const source = fs.readFileSync(path.join(__dirname, "..", "client.js"), "utf8");
let captured = null;
global.window = { __ModuleLoader__: { load: (def) => { captured = def; } } };
new Function("window", source)(global.window);
let dict = {};
const reactStub = {
  createElement: (...args) => ({ args }),
  useEffect: () => {},
  useLayoutEffect: () => {},
  useRef: () => ({ current: null }),
  useState: () => [null, () => {}],
  useMemo: (f) => f()
};
const mod = captured.factory((id) => (id === "react" ? reactStub : id === "react-dom" ? { createPortal: () => null } : {}));

const advisor = { options: { id: "advisor-mode" }, component: () => null, locale: "advisor-mode", inject: (sessionId) => ({ sessionId }) };
const team = { options: { id: "agent-team" }, component: () => null, locale: "agent-team" };
const other = { options: { id: "another-plugin" }, component: () => null, locale: "another-plugin" };
let subs = [];
let registered = null;
const ctx = {
  effect: (fn) => fn(),
  locale: {
    register: (ns, d) => { dict = d.zh || {}; return () => {}; },
    bind: () => (key, vars) => {
      let out = dict[key];
      if (typeof out !== "string") return key;
      if (vars) Object.keys(vars).forEach((k) => { out = out.split("{" + k + "}").join(String(vars[k])); });
      return out;
    }
  },
  slots: {
    inject: (key, fn) => { if (key === "conversation.input.model") fn(); return () => {}; },
    register: (spec) => { registered = spec; return () => {}; },
    entriesOfSlot: (key) => key === "conversation.input.model.options" ? [advisor, team, other] : [],
    subscribe: (key, fn) => { subs.push({ key, fn }); return () => {}; }
  },
  sessions: { list: { getSnapshot: () => ({ byId: {} }) }, binding: () => undefined },
  remote: {}
};

let pass = 0; let fail = 0;
function eq(label, got, want) {
  const a = JSON.stringify(got); const b = JSON.stringify(want);
  if (a === b) { pass++; console.log("  ok   " + label + " = " + a); }
  else { fail++; console.log("  FAIL " + label + "\n         got  " + a + "\n         want " + b); }
}

mod.apply(ctx);
const face = registered.inject();
const ids = face.optionEntries().map((entry) => entry.options.id);
eq("the advisor row is surfaced", ids.includes("advisor-mode"), true);
eq("other model-option contributors are surfaced too", ids.includes("another-plugin"), true);
eq("the mirrored agent-team row is not duplicated", ids.includes("agent-team"), false);
eq("the options slot is watched", subs.length === 1 && subs[0].key === "conversation.input.model.options", true);
const before = face.store.getSnapshot().optionEpoch;
subs[0].fn();
eq("a slot change repaints the slider", face.store.getSnapshot().optionEpoch, before + 1);
eq("the entry locale is available", typeof face.optionLocale("advisor-mode"), "function");
eq("reportFailure reaches the slider error line", (face.reportError("x"), face.store.getSnapshot().error), "x");

console.log("\n" + (fail === 0 ? "ALL PASS (" + pass + ")" : fail + " FAILED of " + (pass + fail)));
process.exit(fail === 0 ? 0 : 1);
