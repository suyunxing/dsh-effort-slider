/* Harness: the model catalogue changed Remote namespaces in dsh 0.2.3-alpha.3.
 *
 * The Host moved `session.modelCatalog()` to `models.catalog()`. This drives the
 * REAL EffortController against three Hosts: one serving only the current
 * namespace, one serving both, and one serving neither, so the read path cannot
 * silently rot back to the retired call. */
const fs = require("fs");
const path = require("path");

const file = path.join(__dirname, "..", "client.js");
const source = fs.readFileSync(file, "utf8");

let captured = null;
global.window = { __ModuleLoader__: { load: (def) => { captured = def; } } };
new Function("window", source)(global.window);

const reactStub = {
  createElement: (...args) => ({ args }),
  useEffect: () => {},
  useLayoutEffect: () => {},
  useRef: () => ({ current: null }),
  useState: () => [null, () => {}],
  useMemo: (f) => f()
};
const mod = captured.factory((id) => (id === "react" ? reactStub : id === "react-dom" ? { createPortal: () => null } : {}));

const lv = (id) => ({ id, name: id.toUpperCase() });
const catalog = {
  default: { provider: "p", model: "wide", reasoningEffort: "high" },
  groups: [
    {
      id: "p",
      name: "P",
      models: [
        { id: "wide", name: "Wide", reasoning: { efforts: ["off", "low", "high", "max"].map(lv), defaultEffort: "high" } }
      ]
    }
  ]
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function makeRig(remote) {
  const state = { modelsCalls: 0, sessionCalls: 0 };
  let dict = {};
  let face = null;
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
      inject: (key, fn) => fn(),
      register: (spec) => { face = spec.inject(); return () => {}; }
    },
    sessions: {
      binding: () => void 0,
      list: { getSnapshot: () => ({ byId: { s1: { id: "s1", retainedBy: { mainView: 1 } } } }) }
    },
    remote
  };
  mod.apply(ctx);
  if (!face) throw new Error("the controller face was never registered");
  return { face, state };
}

function current(modelsState) {
  return {
    models: {
      catalog: async () => { modelsState.modelsCalls += 1; return { ok: true, value: catalog }; }
    }
  };
}

let pass = 0;
let fail = 0;
function eq(label, got, want) {
  const a = JSON.stringify(got);
  const b = JSON.stringify(want);
  if (a === b) { pass++; console.log("  ok   " + label + " = " + a); }
  else { fail++; console.log("  FAIL " + label + "\n         got  " + a + "\n         want " + b); }
}

function levelOf(face) {
  const snap = face.store.getSnapshot();
  return snap.levels.length ? snap.levels[snap.index].id : null;
}

(async () => {
  console.log("\nmodels.catalog() is the current namespace");
  {
    const state = { modelsCalls: 0, sessionCalls: 0 };
    const rig = makeRig(current(state));
    rig.face.setSession("s1");
    await sleep(30);
    eq("  catalogue reads", state.modelsCalls, 1);
    eq("  level follows the projection-free default", levelOf(rig.face), "high");
    eq("  slider is supported", rig.face.store.getSnapshot().supported, true);
    eq("  no error", rig.face.store.getSnapshot().error, null);
  }

  console.log("\nthe retired session.modelCatalog() is still a fallback");
  {
    const state = { modelsCalls: 0, sessionCalls: 0 };
    const remote = {
      session: { modelCatalog: async () => { state.sessionCalls += 1; return { ok: true, value: catalog }; } }
    };
    const rig = makeRig(remote);
    rig.face.setSession("s1");
    await sleep(30);
    eq("  fallback used", state.sessionCalls, 1);
    eq("  level still resolved", levelOf(rig.face), "high");
  }

  console.log("\nwhen both exist the current namespace wins");
  {
    const state = { modelsCalls: 0, sessionCalls: 0 };
    const remote = {
      models: { catalog: async () => { state.modelsCalls += 1; return { ok: true, value: catalog }; } },
      session: { modelCatalog: async () => { state.sessionCalls += 1; return { ok: true, value: catalog }; } }
    };
    const rig = makeRig(remote);
    rig.face.setSession("s1");
    await sleep(30);
    eq("  models.catalog calls", state.modelsCalls, 1);
    eq("  session.modelCatalog calls", state.sessionCalls, 0);
  }

  console.log("\na Host with neither namespace reports unsupported instead of throwing");
  {
    const rig = makeRig({});
    rig.face.setSession("s1");
    await sleep(30);
    const snap = rig.face.store.getSnapshot();
    eq("  ready", snap.ready, true);
    eq("  supported", snap.supported, false);
    eq("  no levels", snap.levels.length, 0);
    eq("  debug names the shape", /^shape:/.test(String(snap.debug)), true);
  }

  console.log("\n" + (fail === 0 ? "ALL PASS (" + pass + ")" : fail + " FAILED of " + (pass + fail)));
  process.exit(fail === 0 ? 0 : 1);
})();
