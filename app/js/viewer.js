// viewer.js — the rigged anatomy figure: load the USDZ, pick regions by tap, pose joints.
//
// Invariants (see CLAUDE.md):
//  • Region identity comes from the USD prim NAME (e.g. "Elbow_L") via app/models/anatomy-rig.json —
//    never from mesh order or colour.
//  • Joint rest rotations are identity (translation-only rest transforms), so a joint's local
//    axes equal the anatomical frame: X = subject's left, Y = up, Z = anterior. LONG = toward the
//    child joint. DOF signs and mirroring are DATA in the rig JSON, not code.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { USDLoader } from "three/addons/loaders/USDLoader.js";

const HIGHLIGHT = new THREE.Color(0x8fc3ff);
const PULSE = new THREE.Color(0x5aa8ff);
const TAP_SLOP_PX = 8;

export async function createViewer({ container, rigMeta, modelUrl, introUrl = null, introMs = 3000, onIntro, onPick, onHover, onStatus, onPairPick, onPairExit }) {
  const status = (s, m) => onStatus?.(s, m);
  status("loading", "Loading the anatomy rig…");

  // --- scene -------------------------------------------------------------------------------
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 1, 0.05, 50);
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(0x000000, 0);
  container.appendChild(renderer.domElement);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.1;
  controls.enablePan = false;
  controls.minDistance = 0.6;
  controls.maxDistance = 6;
  controls.maxPolarAngle = Math.PI * 0.92;

  scene.add(new THREE.HemisphereLight(0xdde7f3, 0x1a2740, 1.6));
  const key = new THREE.DirectionalLight(0xffffff, 2.0);
  key.position.set(2.5, 4, 3);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0x9ec5ff, 0.9);
  rim.position.set(-3, 2, -3);
  scene.add(rim);

  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(1.1, 48),
    new THREE.MeshStandardMaterial({ color: 0x13233f, roughness: 1, metalness: 0, transparent: true, opacity: 0.9 })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = 0.002;
  scene.add(ground);
  const ring = new THREE.Mesh(new THREE.RingGeometry(1.1, 1.13, 64), new THREE.MeshBasicMaterial({ color: 0x2b4670, side: THREE.DoubleSide }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.003; scene.add(ring);

  // --- rig --------------------------------------------------------------------------------
  // The intro model (a real, textured body) downloads alongside the rig; see "intro" below.
  const introLoad = introUrl ? new USDLoader().loadAsync(introUrl).catch(() => null) : null;
  const model = await new USDLoader().loadAsync(modelUrl);
  // Each figure hangs from a pivot group at the root joint (pelvis), so a whole-body placement
  // (lying on the back, seated, turned) is one root transform. Identity root = the standing figure.
  const rootJoint = rigMeta.joints.find((j) => !j.parent);
  const REST_ROOT = new THREE.Vector3(...rootJoint.rest_world);
  function wrapFigure(m) {
    const g = new THREE.Group();
    g.position.copy(REST_ROOT);
    m.position.copy(REST_ROOT).negate();
    g.add(m);
    scene.add(g);
    return g;
  }
  const defenderRoot = wrapFigure(model);

  const bones = new Map();          // bone name -> Bone
  const restQuat = new Map();       // bone name -> rest quaternion
  const prims = [];                 // tappable meshes
  const primInfo = new Map();       // mesh -> { region, side, joint, name }
  let skeleton = null;
  model.traverse((o) => {
    if (o.isBone) { bones.set(o.name, o); restQuat.set(o.name, o.quaternion.clone()); }
    if (o.isSkinnedMesh) {
      skeleton = skeleton || o.skeleton;
      const info = rigMeta.prims[o.name];
      if (!info) return;
      o.material = o.material.clone();           // per-prim highlight
      o.material.emissive = new THREE.Color(0x000000);
      o.frustumCulled = false;                   // skinned bounds are not updated by three
      const side = o.name.endsWith("_L") ? "L" : o.name.endsWith("_R") ? "R" : null;
      primInfo.set(o, { region: info.region, side, joint: info.joint, name: o.name, isJoint: info.shape === "joint" });
      prims.push(o);
    }
  });
  if (!skeleton || prims.length === 0) throw new Error("the USDZ has no skinned region meshes — rebuild with tools/rig/build_anatomy_rig.py");

  const jointMeta = new Map(rigMeta.joints.map((j) => [j.name, j]));
  const longAxis = new Map();
  for (const j of rigMeta.joints) {
    if (!j.child) continue;
    const c = jointMeta.get(j.child);
    longAxis.set(j.name, new THREE.Vector3(...c.rest_world).sub(new THREE.Vector3(...j.rest_world)).normalize());
  }
  const AX = { X: new THREE.Vector3(1, 0, 0), Y: new THREE.Vector3(0, 1, 0), Z: new THREE.Vector3(0, 0, 1) };

  // --- pose state -------------------------------------------------------------------------
  let pair = null; // two-person sequence state (see "two-person view" below); null = single figure
  const angles = new Map(); // bone name -> number[] (deg per DOF)
  const boneFor = (articulation, side) => (side ? `${articulation}_${side}` : articulation);
  const dofsFor = (articulation) => rigMeta.joints.find((j) => j.articulation === articulation)?.dof ?? [];

  // DOF angles (deg, in the rig JSON's DOF order) -> local rotation. Shared by both figures.
  function boneQuat(boneName, vals) {
    const meta = jointMeta.get(boneName);
    const q = new THREE.Quaternion();
    if (!meta) return q;
    const tmp = new THREE.Quaternion();
    meta.dof.forEach((d, i) => {
      const v = vals[i] ?? 0;
      if (!v) return;
      const mirror = d.mirror && meta.side === "R" ? -1 : 1;
      const axis = d.axis === "LONG" ? longAxis.get(boneName) ?? AX.Y : AX[d.axis];
      tmp.setFromAxisAngle(axis, THREE.MathUtils.degToRad(d.sign * mirror * v));
      q.multiply(tmp);
    });
    return q;
  }
  function applyBone(boneName) {
    const bone = bones.get(boneName);
    if (!bone || !jointMeta.has(boneName)) return;
    bone.quaternion.copy(restQuat.get(boneName)).multiply(boneQuat(boneName, angles.get(boneName) ?? []));
  }

  function setJointAngle(articulation, side, dofIndex, deg) {
    const name = boneFor(articulation, side);
    const vals = angles.get(name) ?? new Array(dofsFor(articulation).length).fill(0);
    vals[dofIndex] = deg;
    angles.set(name, vals);
    applyBone(name);
  }
  function getJointAngles(articulation, side) {
    const name = boneFor(articulation, side);
    return (angles.get(name) ?? new Array(dofsFor(articulation).length).fill(0)).slice();
  }
  function resetPose() {
    for (const name of angles.keys()) { angles.set(name, angles.get(name).map(() => 0)); applyBone(name); }
    angles.clear();
    stopDemo();
  }

  // --- selection / highlight --------------------------------------------------------------
  let selected = null; // { region, side }
  function paint() {
    for (const m of prims) {
      const info = primInfo.get(m);
      const on = selected && info.region === selected.region && (selected.side == null || info.side == null || info.side === selected.side);
      m.material.emissive.copy(on ? HIGHLIGHT : new THREE.Color(0x000000));
      m.material.emissiveIntensity = on ? 0.55 : 0;
    }
  }
  function selectRegion(region, side = null) {
    skipIntro();
    if (pair) exitPair();
    selected = region ? { region, side } : null;
    container.dataset.selectedRegion = region ?? "";
    paint();
    if (selected) focusOn(selected);
  }
  function clearSelection() { selectRegion(null); }

  function regionBox(sel) {
    const box = new THREE.Box3();
    const tmp = new THREE.Box3();
    for (const m of prims) {
      const info = primInfo.get(m);
      if (info.region !== sel.region) continue;
      if (sel.side && info.side && info.side !== sel.side) continue;
      m.geometry.computeBoundingBox();
      tmp.copy(m.geometry.boundingBox).applyMatrix4(m.matrixWorld);
      box.union(tmp);
    }
    return box;
  }
  function regionCentre(sel) {
    const box = regionBox(sel);
    return box.isEmpty() ? new THREE.Vector3(0, 0.95, 0) : box.getCenter(new THREE.Vector3());
  }

  // --- camera -----------------------------------------------------------------------------
  const HOME_TARGET = new THREE.Vector3(0, 0.92, 0);
  let camTween = null;
  function fullBodyDistance() {
    const vFov = THREE.MathUtils.degToRad(camera.fov);
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * camera.aspect);
    const byH = (1.95 / 2) / Math.tan(vFov / 2);
    const byW = (1.25 / 2) / Math.tan(hFov / 2);
    return Math.max(byH, byW) * 1.05;
  }
  function tweenCamera(target, distance, ms = 650) {
    const fromT = controls.target.clone();
    const fromP = camera.position.clone();
    const dir = fromP.clone().sub(fromT).normalize();
    const toP = target.clone().add(dir.multiplyScalar(distance));
    const t0 = performance.now();
    camTween = (now) => {
      const k = Math.min(1, (now - t0) / ms);
      const e = k < 0.5 ? 2 * k * k : -1 + (4 - 2 * k) * k;
      controls.target.lerpVectors(fromT, target, e);
      camera.position.lerpVectors(fromP, toP, e);
      if (k >= 1) camTween = null;
    };
  }
  function focusOn(sel) {
    const box = regionBox(sel);
    const size = box.isEmpty() ? 0.3 : box.getSize(new THREE.Vector3()).length();
    // Show the region with limb context: fit a window of `want` metres in the NARROWER field of view.
    const want = THREE.MathUtils.clamp(size * 4, 0.75, 1.3);
    const vFov = THREE.MathUtils.degToRad(camera.fov);
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * camera.aspect);
    const dist = (want / 2) / Math.tan(Math.min(vFov, hFov) / 2);
    tweenCamera(regionCentre(sel), Math.min(dist, fullBodyDistance() * 0.85));
  }
  function resetCamera() { tweenCamera(HOME_TARGET.clone(), fullBodyDistance()); }
  function resize() {
    const w = container.clientWidth, h = container.clientHeight;
    if (w <= 0 || h <= 0) return;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
    // Keep the whole figure framed while nothing is selected (the phone sheet resizes the viewport).
    if (pair?.seq) { fitPair(pair.seq.steps, pair.seq.camera); return; } // the phone sheet resizes the view
    if (!selected && !camTween && !pair && controls) {
      const dir = camera.position.clone().sub(controls.target).normalize();
      camera.position.copy(controls.target).add(dir.multiplyScalar(fullBodyDistance()));
    }
  }
  resize();
  camera.position.set(0.0, 1.05, fullBodyDistance());
  controls.target.copy(HOME_TARGET);
  controls.update();

  // --- demo motion (animate a joint to and past its end range) ----------------------------
  let demo = null;
  function stopDemo() {
    if (!demo) return;
    const { dofIndex, articulation, side, startVal, setup } = demo;
    demo = null;
    if (articulation) setJointAngle(articulation, side, dofIndex, startVal);
    if (setup) setJointAngle(setup.joint, setup.side, setup.dofIndex, setup.startVal);
    paint();
  }
  function playDemo({ joint, axis, direction = 1, side = null, region = null }) {
    skipIntro();
    stopDemo();
    const dofs = dofsFor(joint);
    if (!dofs.length || axis === "none" || axis === "compression") return pulseOnly(region, side);
    let idx = dofs.findIndex((d) => d.motion === axis);
    let dir = direction;
    if (idx < 0) { idx = dofs.findIndex((d) => d.opposite === axis); dir = -direction; }
    if (idx < 0 && (axis === "extension" || axis === "hyperextension")) {
      idx = dofs.findIndex((d) => d.opposite === "hyperextension" || d.opposite === "extension"); dir = -direction;
    }
    if (idx < 0) return pulseOnly(region, side);
    const d = dofs[idx];
    const span = d.range[1] - d.range[0];
    const overshoot = Math.min(30, span * 0.25);
    const target = dir > 0 ? d.range[1] + overshoot : d.range[0] - overshoot;
    const sideUsed = side ?? (jointMeta.has(`${joint}_L`) ? "L" : null);
    const startVal = getJointAngles(joint, sideUsed)[idx] ?? 0;
    // Optional companion pose from the rig data (e.g. bend the elbow so shoulder rotation reads).
    let setup = null;
    if (d.demo_setup) {
      const sJoint = d.demo_setup.joint;
      const sDofs = dofsFor(sJoint);
      const sIdx = sDofs.findIndex((x) => x.motion === d.demo_setup.motion);
      if (sIdx >= 0) {
        const sSide = jointMeta.has(`${sJoint}_L`) ? sideUsed : null;
        setup = { joint: sJoint, side: sSide, dofIndex: sIdx, startVal: getJointAngles(sJoint, sSide)[sIdx] ?? 0, value: d.demo_setup.value };
      }
    }
    const t0 = performance.now();
    demo = { articulation: joint, side: sideUsed, dofIndex: idx, startVal, region, t0, target, setup };
    demo.step = (now) => {
      const t = now - t0;
      const inMs = 900, hold = 600, outMs = 700;
      let v;
      if (t < inMs) v = startVal + (target - startVal) * ease(t / inMs);
      else if (t < inMs + hold) v = target;
      else if (t < inMs + hold + outMs) v = target + (startVal - target) * ease((t - inMs - hold) / outMs);
      else { stopDemo(); return; }
      if (setup) {
        const k = Math.min(1, t / 500);
        setJointAngle(setup.joint, setup.side, setup.dofIndex, setup.startVal + (setup.value - setup.startVal) * ease(k));
      }
      setJointAngle(joint, sideUsed, idx, v);
      pulsePaint(region, sideUsed, (Math.sin(t / 120) + 1) / 2);
    };
  }
  function pulseOnly(region, side) {
    const t0 = performance.now();
    demo = { articulation: null, side, dofIndex: 0, startVal: 0, region, step: (now) => {
      const t = now - t0;
      if (t > 1600) { stopDemo(); return; }
      pulsePaint(region, side, (Math.sin(t / 120) + 1) / 2);
    } };
  }
  function pulsePaint(region, side, k) {
    if (!region) return;
    for (const m of prims) {
      const info = primInfo.get(m);
      if (info.region !== region) continue;
      if (side && info.side && info.side !== side) continue;
      m.material.emissive.copy(PULSE);
      m.material.emissiveIntensity = 0.35 + 0.5 * k;
    }
  }
  const ease = (k) => (k < 0.5 ? 2 * k * k : -1 + (4 - 2 * k) * k);


  // --- two-person view: step-by-step technique sequences -----------------------------------
  // A sequence (knowledge/sequences/*.json, validated by the build) is a list of steps; each step
  // is a pose for BOTH figures (root placement + joint angles in the rig's DOF order) plus the
  // body parts to light up. The viewer only interpolates and paints — it knows no technique.
  // Colour code: attacker = "you" (mint), defender = partner (lavender), parts being moved glow rose.
  const TINT = { attacker: new THREE.Color(0x9fe3c4), defender: new THREE.Color(0xc9c2f7) };
  const GLOW = { attacker: new THREE.Color(0x5fe0ad), defender: new THREE.Color(0xff7f9f) };
  const BLACK = new THREE.Color(0x000000);
  const figures = {
    defender: { group: defenderRoot, bones, restQuat, meshes: prims.map((m) => ({ mesh: m, prim: primInfo.get(m).name, base: m.material.color.clone() })) },
    attacker: null
  };
  let attackerLoading = null;
  function ensureAttacker() {
    if (figures.attacker) return Promise.resolve(figures.attacker);
    attackerLoading ??= new USDLoader().loadAsync(modelUrl).then((m) => {
      const fig = { group: wrapFigure(m), bones: new Map(), restQuat: new Map(), meshes: [] };
      m.traverse((o) => {
        if (o.isBone) { fig.bones.set(o.name, o); fig.restQuat.set(o.name, o.quaternion.clone()); }
        if (o.isSkinnedMesh && rigMeta.prims[o.name]) {
          o.material = o.material.clone();
          o.material.emissive = new THREE.Color(0x000000);
          o.frustumCulled = false;
          fig.meshes.push({ mesh: o, prim: o.name, base: o.material.color.clone() });
        }
      });
      fig.group.visible = false;
      figures.attacker = fig;
      return fig;
    });
    return attackerLoading;
  }

  // step figure data -> { pos, quat, joints }
  function normFigure(f = {}) {
    const r = f.root ?? {};
    const pos = new THREE.Vector3(...(r.pos ?? REST_ROOT.toArray()));
    const e = (r.rot ?? [0, 0, 0]).map((d) => THREE.MathUtils.degToRad(d));
    const quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(e[0], e[1], e[2], "YXZ"));
    return { pos, quat, joints: f.joints ?? {} };
  }
  const normPose = (step) => ({ attacker: normFigure(step.attacker), defender: normFigure(step.defender) });
  function lerpFigure(a, b, k) {
    const joints = {};
    for (const name of new Set([...Object.keys(a.joints), ...Object.keys(b.joints)])) {
      const va = a.joints[name] ?? [], vb = b.joints[name] ?? [];
      const n = Math.max(va.length, vb.length);
      joints[name] = Array.from({ length: n }, (_, i) => (va[i] ?? 0) + ((vb[i] ?? 0) - (va[i] ?? 0)) * k);
    }
    return { pos: new THREE.Vector3().lerpVectors(a.pos, b.pos, k), quat: new THREE.Quaternion().slerpQuaternions(a.quat, b.quat, k), joints };
  }
  const lerpPose = (a, b, k) => ({ attacker: lerpFigure(a.attacker, b.attacker, k), defender: lerpFigure(a.defender, b.defender, k) });
  function poseFigure(fig, p) {
    fig.group.position.copy(p.pos);
    fig.group.quaternion.copy(p.quat);
    for (const [name, bone] of fig.bones) {
      bone.quaternion.copy(fig.restQuat.get(name));
      const vals = p.joints[name];
      if (vals) bone.quaternion.multiply(boneQuat(name, vals));
    }
  }
  function applyPose(p) { poseFigure(figures.attacker, p.attacker); poseFigure(figures.defender, p.defender); }

  function paintPair(highlight, now) {
    const k = (Math.sin(now / 170) + 1) / 2;
    for (const who of ["attacker", "defender"]) {
      const lit = new Set(highlight?.[who] ?? []);
      for (const { mesh, prim } of figures[who].meshes) {
        const on = lit.has(prim);
        mesh.material.emissive.copy(on ? GLOW[who] : BLACK);
        mesh.material.emissiveIntensity = on ? (who === "defender" ? 0.3 + 0.5 * k : 0.45) : 0;
      }
    }
  }
  function tint(on) {
    for (const who of ["attacker", "defender"]) {
      for (const { mesh, base } of figures[who]?.meshes ?? []) {
        mesh.material.color.copy(on ? TINT[who] : base);
        mesh.material.emissive.copy(BLACK);
        mesh.material.emissiveIntensity = 0;
      }
    }
  }

  // Frame every step of the sequence at once, so the camera holds still while the figures move.
  function tweenCameraTo(target, position, ms = 700) {
    const fromT = controls.target.clone(), fromP = camera.position.clone();
    const t0 = performance.now();
    camTween = (now) => {
      const k = Math.min(1, (now - t0) / ms);
      const e = ease(k);
      controls.target.lerpVectors(fromT, target, e);
      camera.position.lerpVectors(fromP, position, e);
      if (k >= 1) camTween = null;
    };
  }
  function fitPair(steps, cam = {}) {
    const box = new THREE.Box3();
    const v = new THREE.Vector3();
    for (const step of steps) {
      applyPose(normPose(step));
      for (const who of ["attacker", "defender"]) {
        figures[who].group.updateMatrixWorld(true);
        for (const bone of figures[who].bones.values()) box.expandByPoint(bone.getWorldPosition(v));
      }
    }
    if (pair?.cur) applyPose(pair.cur); // measuring posed every step; put the current one back
    box.expandByScalar(0.18);
    const target = box.getCenter(new THREE.Vector3());
    const radius = box.getSize(new THREE.Vector3()).length() / 2;
    const vFov = THREE.MathUtils.degToRad(camera.fov);
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * camera.aspect);
    const dist = THREE.MathUtils.clamp((radius / Math.tan(Math.min(vFov, hFov) / 2)) * 1.05, 1.2, 9.5);
    target.y -= radius * 0.22; // sit the pair in the upper part of the view: the step card covers the bottom
    const az = THREE.MathUtils.degToRad(cam.azimuth ?? 35), el = THREE.MathUtils.degToRad(cam.elevation ?? 28);
    const dir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    tweenCameraTo(target, target.clone().add(dir.multiplyScalar(dist)));
  }

  async function enterPair() {
    skipIntro();
    stopDemo();
    const fig = await ensureAttacker();
    selected = null;
    paint();
    fig.group.visible = true;
    tint(true);
    ground.scale.setScalar(1.9);
    ring.scale.setScalar(1.9);
    controls.maxDistance = 10; // two bodies on a portrait phone need the camera further back
    container.dataset.mode = "pair";
    pair = { seq: null, idx: 0, playing: false, cur: null, highlight: null, step: null, cb: {} };
    return pair;
  }
  function exitPair() {
    if (!pair) return;
    pair = null;
    tint(false);
    if (figures.attacker) figures.attacker.group.visible = false;
    defenderRoot.position.copy(REST_ROOT);
    defenderRoot.quaternion.identity();
    for (const [name, bone] of bones) bone.quaternion.copy(restQuat.get(name));
    for (const name of angles.keys()) applyBone(name);
    ground.scale.setScalar(1);
    ring.scale.setScalar(1);
    controls.maxDistance = 6;
    delete container.dataset.mode;
    paint();
    resetCamera();
    onPairExit?.();
  }

  // Show one step instantly (the pose editor uses this; so does a jump while paused).
  function showPose(step) {
    if (!pair) return;
    pair.cur = normPose(step);
    pair.highlight = step.highlight ?? null;
    pair.playing = false;
    applyPose(pair.cur);
    pair.step = (now) => paintPair(pair.highlight, now);
  }

  async function playSequence(seq, { onStep, onState, autoplay = true } = {}) {
    if (!pair) await enterPair();
    const p = pair;
    p.seq = seq;
    p.cb = { onStep, onState };
    const steps = seq.steps;
    const state = () => p.cb.onState?.({ idx: p.idx, count: steps.length, playing: p.playing, atEnd: p.idx === steps.length - 1 && p.phase === "hold" });
    function goto(i, { instant = false } = {}) {
      p.idx = Math.max(0, Math.min(steps.length - 1, i));
      const step = steps[p.idx];
      p.from = p.cur ?? normPose(steps[0]);
      p.to = normPose(step);
      p.highlight = step.highlight ?? null;
      p.ms = instant ? 0 : (step.ms ?? 1200);
      p.t0 = performance.now();
      p.phase = "move";
      p.cb.onStep?.(p.idx, step);
      state();
    }
    p.step = (now) => {
      if (p.phase === "move") {
        const k = p.ms ? Math.min(1, (now - p.t0) / p.ms) : 1;
        p.cur = lerpPose(p.from, p.to, ease(k));
        applyPose(p.cur);
        if (k >= 1) { p.phase = "hold"; p.tHold = now; state(); }
      } else if (p.phase === "hold" && p.playing && now - p.tHold > (steps[p.idx].hold ?? 1600)) {
        if (p.idx < steps.length - 1) goto(p.idx + 1);
        else { p.playing = false; state(); }
      }
      paintPair(p.highlight, now);
    };
    const ctl = {
      play() { if (p.idx === steps.length - 1 && p.phase === "hold") goto(0, { instant: true }); p.playing = true; state(); },
      pause() { p.playing = false; state(); },
      toggle() { p.playing ? ctl.pause() : ctl.play(); },
      next() { goto(p.idx + 1); },
      prev() { goto(p.idx - 1); },
      goto,
      get index() { return p.idx; },
      get playing() { return p.playing; }
    };
    fitPair(steps, seq.camera);
    p.cur = null;
    goto(0, { instant: true });
    p.playing = autoplay;
    state();
    return ctl;
  }

  function pickPair() {
    const meshes = [];
    for (const who of ["attacker", "defender"]) for (const m of figures[who].meshes) {
      m.mesh.computeBoundingSphere(); // skinned bounds go stale once the figure lies down
      meshes.push(m.mesh);
    }
    const hit = ray.intersectObjects(meshes, false)[0];
    if (!hit) { onPairPick?.(null); return; }
    const who = figures.attacker.meshes.some((m) => m.mesh === hit.object) ? "attacker" : "defender";
    onPairPick?.({ who, prim: hit.object.name, joint: rigMeta.prims[hit.object.name]?.joint ?? null });
  }

  // --- intro: a real body first, then the tappable model ------------------------------------
  // For the first few seconds the textured fighter (a static, unrigged mesh) stands where the
  // figure will be, then cross-fades into the anatomy rig, so the abstract model reads as a body.
  // The rig is loaded and tappable throughout; any tap, selection or demo skips straight to it.
  // A slow download never delays the app: if the fighter is not in within INTRO_WAIT_MS of the rig, skip.
  const INTRO_WAIT_MS = 2500, FADE_MS = 900;
  let intro = null; // { phase: "wait" | "show" | "fade" | "done", fighter, mats, t0, fadeMs }
  function setAnatomyOpacity(a, final = false) {
    for (const m of prims) {
      const transparent = !final;
      if (m.material.transparent !== transparent) { m.material.transparent = transparent; m.material.needsUpdate = true; }
      m.material.opacity = a;
      m.material.depthWrite = final || a > 0.5;
    }
  }
  function startIntro(fighter) {
    if (intro?.phase !== "wait") return;
    // Normalise whatever units/up-axis the asset uses to the rig's stature, feet on the ground.
    const box = new THREE.Box3().setFromObject(fighter);
    const size = box.getSize(new THREE.Vector3());
    fighter.scale.multiplyScalar(rigMeta.stature_m / size.y);
    fighter.updateMatrixWorld(true);
    box.setFromObject(fighter);
    const c = box.getCenter(new THREE.Vector3());
    fighter.position.x -= c.x; fighter.position.z -= c.z; fighter.position.y -= box.min.y;
    const mats = [];
    fighter.traverse((o) => { if (o.isMesh) { o.material = o.material.clone(); o.material.transparent = true; mats.push(o.material); } });
    scene.add(fighter);
    Object.assign(intro, { phase: "show", fighter, mats, t0: performance.now() });
    container.dataset.intro = "show";
    onIntro?.("show");
  }
  function endIntro() {
    if (!intro || intro.phase === "done") return;
    if (intro.fighter) {
      scene.remove(intro.fighter);
      intro.fighter.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.map?.dispose(); o.material.dispose(); } });
    }
    intro = { phase: "done" };
    setAnatomyOpacity(1, true);
    container.dataset.intro = "done";
    onIntro?.("done");
  }
  function skipIntro() {
    if (!intro || intro.phase === "done") return;
    if (intro.phase === "show") Object.assign(intro, { phase: "fade", t0: performance.now(), fadeMs: 300 });
    else if (intro.phase === "wait") endIntro();
  }
  if (introLoad) {
    intro = { phase: "wait" };
    container.dataset.intro = "wait";
    setAnatomyOpacity(0);
    Promise.race([introLoad, new Promise((r) => setTimeout(() => r(null), INTRO_WAIT_MS))])
      .then((fighter) => (fighter && intro?.phase === "wait" ? startIntro(fighter) : endIntro()));
    intro.step = (now) => {
      if (intro.phase === "show" && now - intro.t0 > introMs) Object.assign(intro, { phase: "fade", t0: now, fadeMs: FADE_MS });
      if (intro.phase === "fade") {
        const k = Math.min(1, (now - intro.t0) / intro.fadeMs);
        for (const m of intro.mats) m.opacity = 1 - k;
        setAnatomyOpacity(k);
        if (k >= 1) endIntro();
      }
    };
  }

  // --- picking ----------------------------------------------------------------------------
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  let down = null;
  renderer.domElement.addEventListener("pointerdown", (e) => { skipIntro(); down = { x: e.clientX, y: e.clientY, id: e.pointerId }; });
  renderer.domElement.addEventListener("pointerup", (e) => {
    if (!down || down.id !== e.pointerId) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    down = null;
    if (moved > TAP_SLOP_PX) return;
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    if (pair) { pickPair(); return; }
    const hits = ray.intersectObjects(prims, false);
    if (!hits.length) { onPick?.(null); return; }
    // Joint spheres and limb capsules share a surface at the joint; on a near-tie prefer the joint.
    let hit = hits[0];
    for (const h of hits) {
      if (h.distance - hits[0].distance > 0.015) break;
      if (primInfo.get(h.object).isJoint) { hit = h; break; }
    }
    const info = primInfo.get(hit.object);
    onPick?.({ region: info.region, side: info.side, prim: info.name, joint: info.joint });
  });
  renderer.domElement.addEventListener("pointercancel", () => { down = null; });

  // Mouse hover (desktop/laptop): pointer cursor + onHover(region) so the app can label what a
  // click would select. Touch never hovers, so phones and iPads are unaffected. One raycast per frame max.
  let hoverEvt = null, hoverKey = "";
  renderer.domElement.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse" || e.buttons || pair) return;
    if (!hoverEvt) requestAnimationFrame(() => {
      const ev = hoverEvt; hoverEvt = null;
      const r = renderer.domElement.getBoundingClientRect();
      ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      const h = ray.intersectObjects(prims, false)[0];
      const info = h ? primInfo.get(h.object) : null;
      renderer.domElement.style.cursor = info ? "pointer" : "";
      const key = info ? `${info.region}/${info.side ?? ""}` : "";
      if (key !== hoverKey || info) onHover?.(info ? { region: info.region, side: info.side, x: ev.clientX - r.left, y: ev.clientY - r.top } : null);
      hoverKey = key;
    });
    hoverEvt = e;
  });
  renderer.domElement.addEventListener("pointerleave", () => { hoverKey = ""; renderer.domElement.style.cursor = ""; onHover?.(null); });

  // --- loop -------------------------------------------------------------------------------
  let raf = null;
  function loop(now) {
    camTween?.(now);
    demo?.step?.(now);
    pair?.step?.(now);
    intro?.step?.(now);
    controls.update();
    if (container.clientWidth > 0 && container.clientHeight > 0) renderer.render(scene, camera);
    raf = requestAnimationFrame(loop);
  }
  // Defer to the next frame: resizing the renderer inside the observer callback trips WebKit's
  // "ResizeObserver loop completed with undelivered notifications" while the sheet animates.
  let resizeQueued = false;
  const ro = new ResizeObserver(() => {
    if (resizeQueued) return;
    resizeQueued = true;
    requestAnimationFrame(() => { resizeQueued = false; resize(); });
  });
  ro.observe(container);
  raf = requestAnimationFrame(loop);
  status("loaded", "Tap any joint or body part.");

  const __debug = {
    state() {
      const c = selected ? regionCentre(selected) : null;
      return { cam: camera.position.toArray(), target: controls.target.toArray(), centre: c?.toArray() ?? null, aspect: camera.aspect,
        canvas: [renderer.domElement.clientWidth, renderer.domElement.clientHeight], tweening: !!camTween };
    },
    // screen-space (CSS px within the canvas) centre of a prim — used by the e2e tap test
    project(primName) {
      const m = prims.find((p) => p.name === primName);
      if (!m) return null;
      const c = regionCentre({ region: primInfo.get(m).region, side: primInfo.get(m).side });
      const v = c.clone().project(camera);
      const r = renderer.domElement.getBoundingClientRect();
      return { x: ((v.x + 1) / 2) * r.width, y: ((1 - v.y) / 2) * r.height };
    }
  };

  return {
    __debug,
    selectRegion, clearSelection, resetPose, resetCamera, setJointAngle, getJointAngles, playDemo, stopDemo,
    enterPair, exitPair, playSequence, showPose, fitPair, inPair: () => !!pair, skipIntro,
    dofsFor, hasSide: (articulation) => bones.has(`${articulation}_L`),
    dispose() { cancelAnimationFrame(raf); ro.disconnect(); controls.dispose(); renderer.dispose(); }
  };
}
