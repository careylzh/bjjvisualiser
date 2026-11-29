// sequence.js — the two-person, step-by-step player that "Show on figure" opens when a technique
// has a sequence in knowledge/sequences/. The viewer animates; this file only renders the legend,
// the step caption and the controls. Colour code (matches viewer.js TINT/GLOW):
//   mint = you (the attacker, the moves to copy) · lavender = your partner · rose glow = being moved.
const el = (tag, attrs = {}, ...children) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") n.className = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else if (v !== null && v !== undefined && v !== false) n.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat()) if (c != null) n.append(c.nodeType ? c : document.createTextNode(String(c)));
  return n;
};

export function createSequencePlayer({ dom, knowledge, viewer }) {
  const legend = el("div", { class: "seq-legend", "aria-label": "Colour key" },
    el("span", { class: "key you" }, el("i"), "You: copy these moves"),
    el("span", { class: "key partner" }, el("i"), "Partner"),
    el("span", { class: "key moved" }, el("i"), "Being moved"));
  const title = el("strong", { class: "seq-title" });
  const draft = el("span", { class: "badge conf-low", title: "Rough poses, not yet reviewed against the sources in the pose editor" }, "draft");
  const count = el("span", { class: "seq-count" });
  const caption = el("p", { class: "seq-caption", "aria-live": "polite" });
  const dots = el("div", { class: "seq-dots", role: "tablist", "aria-label": "Steps" });
  const playBtn = el("button", { type: "button", class: "btn primary seq-play", onclick: () => ctl?.toggle() }, "Pause");
  const bar = el("div", { class: "seq-bar", role: "region", "aria-label": "Step-by-step technique" },
    el("div", { class: "seq-head" }, title, draft, count,
      el("button", { type: "button", class: "ghost seq-close", "aria-label": "Close the two-person view", onclick: () => close() }, "✕")),
    caption,
    el("div", { class: "seq-controls" },
      el("button", { type: "button", class: "btn seq-prev", "aria-label": "Previous step", onclick: () => ctl?.prev() }, "‹ Back"),
      playBtn,
      el("button", { type: "button", class: "btn seq-next", "aria-label": "Next step", onclick: () => ctl?.next() }, "Next ›")),
    dots);
  legend.hidden = bar.hidden = true;
  dom.viewport.append(legend, bar);

  let ctl = null;
  let steps = [];

  async function open(techniqueId) {
    const seq = knowledge.sequences?.[techniqueId];
    if (!seq) return false;
    steps = seq.steps;
    title.textContent = seq.title;
    draft.hidden = seq.status !== "draft";
    dots.replaceChildren(...steps.map((_, i) => el("button", { type: "button", role: "tab", "aria-label": `Step ${i + 1}`, onclick: () => { ctl?.pause(); ctl?.goto(i); } })));
    dom.sideBadge.hidden = true;
    legend.hidden = bar.hidden = false;
    dom.app.dataset.pair = "on";
    if (dom.app.dataset.sheet !== "peek") dom.app.dataset.sheet = "peek"; // phones: give the two figures the room
    caption.textContent = "Loading your partner…";
    ctl = await viewer.playSequence(seq, {
      onStep: (i, step) => {
        count.textContent = `${i + 1} / ${steps.length}`;
        caption.textContent = step.caption;
        [...dots.children].forEach((d, k) => { d.classList.toggle("is-active", k === i); d.setAttribute("aria-selected", k === i); });
      },
      onState: ({ playing, atEnd }) => { playBtn.textContent = playing ? "Pause" : atEnd ? "Replay" : "Play"; }
    });
    return true;
  }
  // Called by the viewer when the two-person view ends for any reason (close, reset, a new region).
  function hide() {
    ctl = null;
    legend.hidden = bar.hidden = true;
    delete dom.app.dataset.pair;
  }
  function close() { viewer.exitPair(); hide(); }

  document.addEventListener("keydown", (e) => {
    if (!ctl || e.target.closest?.("input, select, textarea")) return;
    if (e.key === "ArrowRight") ctl.next();
    else if (e.key === "ArrowLeft") ctl.prev();
    else if (e.key === " " && !e.target.closest?.("button")) { e.preventDefault(); ctl.toggle(); }
  });

  return { open, close, hide, has: (id) => !!knowledge.sequences?.[id], isOpen: () => !!ctl };
}
