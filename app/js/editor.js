// editor.js — the pose editor for step-by-step sequences (knowledge/sequences/*.json, D-5).
// Tap a body part on either figure (or pick it from the list) and drag its sliders; move/turn a whole
// figure with the root sliders. Steps can be added, duplicated, reordered and previewed. Download
// writes the JSON the build validates. Nothing here decides what is TRUE about a technique: the
// sources and the "draft" / "reviewed" status are the author's call, and the build gate still runs.
import { createViewer } from "./viewer.js";

const $ = (id) => document.getElementById(id);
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
const clone = (x) => JSON.parse(JSON.stringify(x));
const STORE = "bjj-pose-editor-v1";
const FINISH_OVERSHOOT = 40; // must match tools/knowledge/build.mjs

const [knowledge, rigMeta] = await Promise.all([
  fetch("./data/knowledge.json").then((r) => r.json()),
  fetch("./models/anatomy-rig.json").then((r) => r.json())
]);
const joints = rigMeta.joints.filter((j) => j.dof.length);
const rootRest = rigMeta.joints.find((j) => !j.parent).rest_world;
const primsByJoint = {};
for (const [prim, info] of Object.entries(rigMeta.prims)) (primsByJoint[info.joint] ??= []).push(prim);

const blankFigure = (x, yaw) => ({ root: { pos: [x, rootRest[1], 0], rot: [0, yaw, 0] }, joints: {} });
function blankSequence(t) {
  const p = t.positions[0];
  return {
    technique: t.id, position: p.position, attacker_role: p.attacker_role,
    title: `${t.name} from ${knowledge.positions.find((x) => x.id === p.position)?.label.toLowerCase() ?? p.position}`,
    status: "draft",
    sources: t.sources.slice(0, 3).map((s) => ({ ref: s.ref, locator: s.locator ?? "" })),
    camera: { azimuth: 35, elevation: 28 },
    steps: [0, 1].map((i) => ({ caption: i ? "Finish: …" : "Start position: …", ms: 1200, hold: 2000,
      attacker: blankFigure(-0.45, 90), defender: blankFigure(0.45, -90), highlight: { attacker: [], defender: [] }, ...(i ? { finish: true } : {}) }))
  };
}

// ---- state --------------------------------------------------------------------------------
let saved = null;
try { saved = JSON.parse(localStorage.getItem(STORE) ?? "null"); } catch { saved = null; }
let seq = saved?.seq ?? clone(knowledge.sequences?.kimura ?? blankSequence(knowledge.techniques[0]));
let stepIdx = 0, who = "attacker", jointName = "shoulder_L";
const persist = () => localStorage.setItem(STORE, JSON.stringify({ seq }));
const step = () => seq.steps[stepIdx];
const fig = () => step()[who];

const viewer = await createViewer({
  container: $("viewport"), rigMeta, modelUrl: "./models/anatomy-rig.usdz",
  onStatus: (s, m) => { $("viewport").dataset.viewerStatus = s; $("viewerStatus").textContent = m; },
  onPairPick: (hit) => { if (!hit?.joint) return; who = hit.who; jointName = hit.joint; render(); }
});
await viewer.enterPair();
const show = () => viewer.showPose(step());
show();
viewer.fitPair(seq.steps, seq.camera);

// ---- panel --------------------------------------------------------------------------------
function slider(label, value, min, max, stepSize, onInput, extra = {}) {
  const out = el("span", { class: "val" }, String(value));
  return el("label", { class: "ed-slider" }, el("span", {}, label), out,
    el("input", { type: "range", class: "range", min, max, step: stepSize, value, ...extra,
      oninput: (e) => { const v = Number(e.target.value); out.textContent = String(v); onInput(v); } }));
}
function field(label, input) { return el("label", { class: "ed-field" }, el("span", {}, label), input); }

function render() {
  const t = knowledge.techniques.find((x) => x.id === seq.technique);
  const s = step();
  const f = fig();
  const meta = rigMeta.joints.find((j) => j.name === jointName);
  const vals = f.joints[jointName] ?? new Array(meta.dof.length).fill(0);
  const lit = new Set(s.highlight?.[who] ?? []);
  const slack = s.finish && who === "defender" && (primsByJoint[jointName] ?? []).some((p) => lit.has(p)) ? FINISH_OVERSHOOT : 0;

  $("edPanel").replaceChildren(
    el("section", { class: "ed-box" },
      el("h2", {}, "Sequence"),
      field("Technique", el("select", { onchange: (e) => {
        const nt = knowledge.techniques.find((x) => x.id === e.target.value);
        seq = clone(knowledge.sequences?.[nt.id] ?? blankSequence(nt)); stepIdx = 0; persist(); show(); viewer.fitPair(seq.steps, seq.camera); render();
      } }, ...knowledge.techniques.map((x) => el("option", { value: x.id, selected: x.id === seq.technique },
        `${x.name}${knowledge.sequences?.[x.id] ? " ●" : ""}`)))),
      field("Position", el("select", { onchange: (e) => { const [p, r] = e.target.value.split("/"); seq.position = p; seq.attacker_role = r; persist(); } },
        ...t.positions.map((p) => el("option", { value: `${p.position}/${p.attacker_role}`, selected: p.position === seq.position && p.attacker_role === seq.attacker_role },
          `${knowledge.positions.find((x) => x.id === p.position)?.label ?? p.position} (${p.attacker_role})`)))),
      field("Title", el("input", { type: "text", value: seq.title, oninput: (e) => { seq.title = e.target.value; persist(); } })),
      field("Status", el("select", { onchange: (e) => { seq.status = e.target.value; persist(); } },
        el("option", { value: "draft", selected: seq.status === "draft" }, "draft: rough, shows a badge"),
        el("option", { value: "reviewed", selected: seq.status === "reviewed" }, "reviewed: checked against the sources"))),
      el("details", { class: "ed-sources" }, el("summary", {}, `Sources (${seq.sources.length})`),
        ...t.sources.map((src) => el("label", { class: "ed-check" },
          el("input", { type: "checkbox", checked: seq.sources.some((x) => x.ref === src.ref), onchange: (e) => {
            seq.sources = e.target.checked ? [...seq.sources, { ref: src.ref, locator: src.locator ?? "" }] : seq.sources.filter((x) => x.ref !== src.ref); persist(); render();
          } }), knowledge.sources[src.ref]?.title ?? src.ref))),
      el("div", { class: "card-actions" },
        el("button", { class: "btn", type: "button", onclick: preview }, "▶ Preview"),
        el("button", { class: "btn", type: "button", onclick: () => viewer.fitPair(seq.steps, seq.camera) }, "Frame camera"),
        el("button", { class: "btn primary", type: "button", onclick: download }, "Download JSON"),
        el("button", { class: "btn", type: "button", onclick: copy }, "Copy JSON"),
        el("label", { class: "btn" }, "Import…", el("input", { type: "file", accept: ".json", hidden: true, onchange: importFile })))),

    el("section", { class: "ed-box" },
      el("h2", {}, "Steps"),
      el("ol", { class: "ed-steps" }, ...seq.steps.map((st, i) => el("li", {},
        el("button", { type: "button", class: `chip ${i === stepIdx ? "is-active" : ""}`, onclick: () => { stepIdx = i; show(); render(); } },
          `${i + 1}${st.finish ? " · finish" : ""}`), el("span", { class: "muted small" }, st.caption.slice(0, 60))))),
      el("div", { class: "card-actions" },
        el("button", { class: "btn", type: "button", onclick: () => { seq.steps.splice(stepIdx + 1, 0, clone(s)); stepIdx++; persist(); show(); render(); } }, "Duplicate"),
        el("button", { class: "btn", type: "button", disabled: stepIdx === 0, onclick: () => move(-1) }, "↑"),
        el("button", { class: "btn", type: "button", disabled: stepIdx === seq.steps.length - 1, onclick: () => move(1) }, "↓"),
        el("button", { class: "btn", type: "button", disabled: seq.steps.length <= 2, onclick: () => { seq.steps.splice(stepIdx, 1); stepIdx = Math.max(0, stepIdx - 1); persist(); show(); render(); } }, "Delete")),
      field("Caption (gym words: say \"you\" and \"them\")", el("textarea", { rows: 3, oninput: (e) => { s.caption = e.target.value; persist(); } }, s.caption)),
      el("div", { class: "ed-row" },
        field("Move (ms)", el("input", { type: "number", min: 0, max: 6000, step: 100, value: s.ms ?? 1200, oninput: (e) => { s.ms = Number(e.target.value); persist(); } })),
        field("Hold (ms)", el("input", { type: "number", min: 0, max: 10000, step: 100, value: s.hold ?? 1600, oninput: (e) => { s.hold = Number(e.target.value); persist(); } })),
        el("label", { class: "ed-check" }, el("input", { type: "checkbox", checked: !!s.finish, onchange: (e) => { if (e.target.checked) s.finish = true; else delete s.finish; persist(); render(); } }), "Finish step"))),

    el("section", { class: "ed-box" },
      el("h2", {}, "Pose"),
      el("div", { class: "segmented" }, ...["attacker", "defender"].map((w) =>
        el("button", { type: "button", class: who === w ? "is-active" : "", onclick: () => { who = w; render(); } }, w === "attacker" ? "You (attacker)" : "Partner (defender)"))),
      el("p", { class: "muted small" }, "Tap a body part on either figure, or choose a joint:"),
      field("Joint", el("select", { onchange: (e) => { jointName = e.target.value; render(); } },
        ...joints.map((j) => el("option", { value: j.name, selected: j.name === jointName }, j.name.replace("_L", " (left)").replace("_R", " (right)"))))),
      ...meta.dof.map((d, k) => slider(`${d.motion.replaceAll("_", " ")} / ${d.opposite.replaceAll("_", " ")}`, vals[k] ?? 0, d.range[0] - slack, d.range[1] + slack, 1, (v) => {
        const arr = (f.joints[jointName] ??= new Array(meta.dof.length).fill(0)); arr[k] = v;
        if (arr.every((x) => x === 0)) delete f.joints[jointName];
        persist(); show();
      })),
      slack ? el("p", { class: "muted small" }, `Finish step: this lit-up joint may go ${FINISH_OVERSHOOT}° past its normal limit.`) : null,
      el("div", { class: "ed-lit" }, el("span", { class: "muted small" }, "Light up:"),
        ...(primsByJoint[jointName] ?? []).map((p) => el("label", { class: "ed-check" },
          el("input", { type: "checkbox", checked: lit.has(p), onchange: (e) => {
            s.highlight ??= { attacker: [], defender: [] }; s.highlight[who] ??= [];
            s.highlight[who] = e.target.checked ? [...new Set([...s.highlight[who], p])] : s.highlight[who].filter((x) => x !== p);
            persist(); show(); render();
          } }), p))),
      el("h3", {}, "Whole body (root at the hips)"),
      ...["x (left/right)", "y (height)", "z (front/back)"].map((lab, k) => slider(`move ${lab}`, f.root.pos[k], k === 1 ? 0 : -1.5, k === 1 ? 1.2 : 1.5, 0.005, (v) => { f.root.pos[k] = v; persist(); show(); })),
      ...["tilt (lie down / sit up)", "turn", "roll onto a side"].map((lab, k) => slider(lab, f.root.rot[k], -180, 180, 1, (v) => { f.root.rot[k] = v; persist(); show(); })),
      el("div", { class: "card-actions" },
        el("button", { class: "btn", type: "button", onclick: () => { delete f.joints[jointName]; persist(); show(); render(); } }, "Reset this joint"),
        el("button", { class: "btn", type: "button", onclick: () => { if (stepIdx > 0) { s[who] = clone(seq.steps[stepIdx - 1][who]); persist(); show(); render(); } } }, "Copy figure from previous step"))),

    el("section", { class: "ed-box" },
      el("h2", {}, "Camera"),
      slider("azimuth", seq.camera?.azimuth ?? 35, -180, 180, 1, (v) => { (seq.camera ??= {}).azimuth = v; persist(); }),
      slider("elevation", seq.camera?.elevation ?? 28, 0, 89, 1, (v) => { (seq.camera ??= {}).elevation = v; persist(); }),
      el("p", { class: "muted small" }, "Press \"Frame camera\" to see the change. Saved in your browser as you go; Download writes knowledge/sequences/<technique>.json."))
  );
}
function move(d) {
  const [x] = seq.steps.splice(stepIdx, 1); stepIdx += d; seq.steps.splice(stepIdx, 0, x); persist(); show(); render();
}
// Round and drop all-zero joints so the JSON stays small and diffable.
function exportJson() {
  const out = clone(seq);
  for (const st of out.steps) for (const w of ["attacker", "defender"]) {
    st[w].root.pos = st[w].root.pos.map((x) => +Number(x).toFixed(3));
    st[w].root.rot = st[w].root.rot.map((x) => Math.round(x));
    for (const [n, v] of Object.entries(st[w].joints)) { st[w].joints[n] = v.map((x) => Math.round(x)); if (st[w].joints[n].every((x) => x === 0)) delete st[w].joints[n]; }
  }
  return JSON.stringify(out, null, 1) + "\n";
}
function download() {
  const a = el("a", { href: URL.createObjectURL(new Blob([exportJson()], { type: "application/json" })), download: `${seq.technique}.json` });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
async function copy() { await navigator.clipboard.writeText(exportJson()); }
async function importFile(e) {
  const file = e.target.files?.[0]; if (!file) return;
  seq = JSON.parse(await file.text()); stepIdx = 0; persist(); show(); viewer.fitPair(seq.steps, seq.camera); render();
}
async function preview() {
  await viewer.playSequence(seq, { onStep: (i) => { stepIdx = i; }, onState: ({ playing, atEnd }) => { if (!playing && atEnd) render(); } });
}

render();
window.__editor = { get seq() { return seq; }, viewer };
