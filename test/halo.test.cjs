"use strict";
/* Exercises composerBox() and createHalo() against a fake DOM.
 *
 * The halo is geometry + CSS custom properties: no canvas, no canvas stubs
 * needed. What we want to prove is that the card is found from the trigger,
 * that the ring is positioned on the card's rect, and that the effort level
 * drives alpha, glow radius and the "hot" breathing flag. */
const fs = require("node:fs");
const path = require("node:path");

const SOURCE = path.join(__dirname, "..", "client.js");

let failures = 0;
let checks = 0;
function eq(label, actual, expected) {
  checks += 1;
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a !== b) {
    failures += 1;
    console.log("  FAIL   " + label + "\n         got " + a + "\n         want " + b);
  } else {
    console.log("  ok     " + label);
  }
}

/* ---------------- slice ---------------- */

const src = fs.readFileSync(SOURCE, "utf8");
const from = src.indexOf('    const HALO_KEY = "effort-slider:halo";');
if (from < 0) throw new Error("halo helpers not found");
const tail = "      return { place, retain, release };\n    }\n";
const to = src.indexOf(tail, from);
if (to < 0) throw new Error("end of createHalo not found");
const slice = src.slice(from, to + tail.length);

/* ---------------- fake dom ---------------- */

function makeStyle() {
  const vars = {};
  return {
    vars,
    opacity: "0",
    left: "",
    top: "",
    width: "",
    height: "",
    borderRadius: "",
    visibility: "",
    setProperty(name, value) {
      vars[name] = value;
    }
  };
}

const pending = [];
let rafId = 0;
function raf(cb) {
  rafId += 1;
  pending.push(cb);
  return rafId;
}
function flush() {
  const queue = pending.splice(0);
  queue.forEach((cb) => cb());
}

/* The slow poll is a timer; keep it under the test's control. */
const timers = new Map();
let timerId = 0;
function fakeSetTimeout(cb) {
  timerId += 1;
  timers.set(timerId, cb);
  return timerId;
}
function fakeClearTimeout(id) {
  timers.delete(id);
}
function runTimers() {
  const queue = Array.from(timers.values());
  timers.clear();
  queue.forEach((cb) => cb());
}

/* Whatever covers the composer in elementFromPoint terms. */
let cover = null;

const document = {
  body: { appendChild(node) { document.body.children.push(node); }, children: [] },
  createElement(tag) {
    return {
      tagName: tag,
      className: "",
      style: makeStyle(),
      dataset: {},
      attributes: {},
      setAttribute(name, value) {
        this.attributes[name] = value;
      }
    };
  },
  addEventListener() {},
  querySelector() {
    return null;
  },
  querySelectorAll(sel) {
    if (sel !== ".es-halo") return [];
    return document.body.children.filter((child) => child.className === "es-halo");
  },
  /* Whoever is on top of the composer at this point. */
  elementFromPoint() {
    return cover;
  }
};

const window = {
  localStorage: {
    store: {},
    getItem(key) {
      return Object.prototype.hasOwnProperty.call(this.store, key) ? this.store[key] : null;
    },
    setItem(key, value) {
      this.store[key] = value;
    }
  },
  requestAnimationFrame: raf,
  addEventListener() {},
  getComputedStyle: () => ({ borderTopLeftRadius: "18px" })
};

const sandbox = new Function(
  "window",
  "document",
  "setTimeout",
  "clearTimeout",
  slice + "\nreturn { composerBox, createHalo, haloLayer, readHaloPref, writeHaloPref };"
);

const api = sandbox(window, document, fakeSetTimeout, fakeClearTimeout);

/* ---------------- preference ---------------- */

eq("the halo is on by default", api.readHaloPref(), true);
api.writeHaloPref(false);
eq("switching it off is remembered", api.readHaloPref(), false);
api.writeHaloPref(true);
eq("and it can be switched back on", api.readHaloPref(), true);

/* ---------------- fixtures ---------------- */

const textbox = { tagName: "TEXTAREA" };

function makeCard(rect) {
  const card = {
    tagName: "DIV",
    isConnected: true,
    rect,
    querySelector(sel) {
      return sel.indexOf("textarea") >= 0 ? textbox : null;
    },
    getBoundingClientRect() {
      return rect;
    },
    closest() {
      return null;
    },
    parentElement: null
  };
  return card;
}

/* ---------------- composer lookup ---------------- */

const card = makeCard({ left: 120, top: 480, width: 820, height: 132 });
let activeCard = card;
const trigger = {
  tagName: "BUTTON",
  isConnected: true,
  parentElement: { tagName: "SPAN", parentElement: null, querySelector: () => null },
  closest(sel) {
    return sel === '[class*="_card"]' ? activeCard : null;
  }
};

eq("the card is found from the trigger", api.composerBox(trigger) === card, true);
eq("a detached trigger has no card", api.composerBox(null), null);
eq(
  "a card without a text field is skipped",
  api.composerBox({ closest: () => ({ querySelector: () => null }), parentElement: null }),
  null
);

/* ---------------- halo placement ---------------- */

/* A ring orphaned by an earlier copy of this module must be swept away. */
const orphanParent = {
  removeChild(child) {
    const at = document.body.children.indexOf(child);
    if (at >= 0) document.body.children.splice(at, 1);
  }
};
const orphan = { className: "es-halo", parentNode: orphanParent };
document.body.children.push(orphan);
const halo = api.createHalo();
halo.place(card, { hue: 280, heat: 1, open: false, hot: true });
flush();

const node = document.body.children[0];
eq("one node is appended to the body", document.body.children.length, 1);
eq("the orphaned ring is swept away", document.body.children.indexOf(orphan) < 0, true);
eq("the node carries the halo class", node.className, "es-halo");
eq("it is hidden from assistive tech", node.attributes["aria-hidden"], "true");
eq("it sits two pixels outside the card", [node.style.left, node.style.top], ["118px", "478px"]);
eq("it is sized four pixels larger", [node.style.width, node.style.height], ["824px", "136px"]);
eq("the radius follows the card", node.style.borderRadius, "20px");
eq("the hue reaches the custom property", node.style.vars["--es-hue"], "280");
eq("max effort is fully lit", node.style.opacity, "1.000");
eq("max effort breathes", node.dataset.hot, "1");
eq("a visible ring is not hidden", node.style.visibility, "visible");
eq("every mount shares one ring", api.haloLayer() === api.haloLayer(), true);

halo.place(card, { hue: 200, heat: 0, open: false, hot: false });
flush();
eq("the lowest level is dim, not off", node.style.opacity, "0.200");
eq("the lowest level does not breathe", node.dataset.hot, "0");
eq("alpha grows with effort", Number(node.style.vars["--es-a0"]) < 0.11, true);

halo.place(card, { hue: 200, heat: 0.4, open: true, hot: false });
flush();
eq("an open panel lifts the ring above its resting value", node.style.opacity, "0.772");
eq("the glow radius is driven by heat", node.style.vars["--es-b2"], "65.2px");

/* The host rebuilt the composer card: the ring must follow it, not freeze. */
const rebuilt = makeCard({ left: 60, top: 300, width: 700, height: 100 });
card.isConnected = false;
activeCard = rebuilt;
halo.place(card, { hue: 210, heat: 0.5, open: false, hot: false }, trigger);
flush();
eq("a rebuilt card is found again", [node.style.left, node.style.top], ["58px", "298px"]);
eq("and the ring stays visible", node.style.visibility, "visible");

/* The composer can move without resizing: the centred empty state hands over
   to the docked conversation view. No resize, no scroll — only tracking keeps
   the ring on the card. */
rebuilt.rect.top = 240;
rebuilt.rect.left = 75;
flush();
flush();
eq("the ring follows a card that only moved", [node.style.left, node.style.top], ["73px", "238px"]);

/* A panel settles over the composer without moving it: the ring has to yield
   to whatever the page says is on top, not paint over it. */
const panel = { tagName: "DIV", closest: () => null };
cover = panel;
runTimers();
eq("a panel over the composer hides the ring", node.style.visibility, "hidden");
eq("and drops the lit state", node.dataset.on, "0");

cover = null;
runTimers();
eq("the ring comes back once the panel is gone", node.style.visibility, "visible");
eq("and is lit again", node.dataset.on, "1");

/* Our own popup rests on the card edge; that must not count as a cover. */
cover = { tagName: "DIV", closest: (sel) => (sel.indexOf(".es-menu") >= 0 ? {} : null) };
runTimers();
eq("our own menu on top does not hide the ring", node.style.visibility, "visible");
cover = null;

/* The chat container answers for the gaps a card leaves in its own box; it
   wraps the composer, it is not laid over it. */
cover = { tagName: "DIV", closest: () => null, contains: (el) => el === rebuilt };
runTimers();
eq("an ancestor of the card is not a cover", node.style.visibility, "visible");
cover = null;

halo.place(null, { hue: 200, heat: 1, open: true, hot: true });
flush();
eq("without a card the ring is hidden", node.dataset.on, "0");
eq("and fully transparent", node.style.opacity, "0.000");
eq("and taken out of the paint", node.style.visibility, "hidden");

halo.release();
eq("release clears the breathing flag", node.dataset.hot, "0");
eq("release leaves nothing painted", node.style.opacity, "0.000");
eq("release empties the ring", node.style.visibility, "hidden");
eq("release drops the on flag", node.dataset.on, "0");

console.log("\n" + (failures ? "FAILURES: " + failures : "ALL PASS (" + checks + ")"));
if (failures) process.exitCode = 1;
