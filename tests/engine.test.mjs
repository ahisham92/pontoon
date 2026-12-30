// The calculation engine's tests, run by `node --test` (and from pytest).
// 1. Every closed-form verification in engine/verify.js must pass.
// 2. Each pontoon type analyses with its defaults, and the results behave as physics says.
// 3. The Revit (IFC4) export is well formed and complete.
import test from "node:test";
import assert from "node:assert/strict";
import { CHECKS, runCheck } from "../pontoon_app/static/engine/verify.js";
import { analyse } from "../pontoon_app/static/engine/analyse.js";
import { exportIFC, guid } from "../pontoon_app/static/engine/ifc.js";
import { KINDS } from "../pontoon_app/static/engine/project.js";
import { equilibrium, initial } from "../pontoon_app/static/engine/hydro.js";
import { variants, summarise } from "../pontoon_app/static/engine/options.js";
import { buildSheets, schedulesCSV, pileParams, meshFor } from "../pontoon_app/static/engine/drawings.js";
import { toPDF, toDXF, toSVG } from "../pontoon_app/static/engine/sheetout.js";

for (const c of CHECKS) {
  test(`verify: ${c.name}`, () => {
    const r = runCheck(c);
    assert.ok(r.ok, JSON.stringify(r.rows));
  });
}

const results = Object.fromEntries(KINDS.map((k) => [k, analyse({ type: k })]));

for (const k of KINDS) {
  test(`analyse: ${k} with defaults`, () => {
    const r = results[k];
    assert.ok(r.checks.length >= 15);
    for (const c of r.checks) {
      assert.ok(c.src && c.src.length > 2, `${c.name} cites its source`);
      if (c.ratio !== null) assert.ok(Number.isFinite(c.value), `${c.name} has a value`);
      if (c.ratio !== null && Number.isFinite(c.ratio)) assert.equal(c.pass, c.ratio <= 1 + 1e-9, c.name);
    }
    assert.ok(r.piles.n >= 2 && r.piles.Lreq > 0);
    assert.ok(r.dyn.heave > 0 && r.dyn.roll > 0);
  });
}

test("every pontoon type's defaults pass every check", () => {
  for (const k of KINDS) assert.ok(results[k].pass, `${k}: ${results[k].worst?.name}`);
});

test("a heavier deck floats lower", () => {
  const a = results.concrete, b = analyse({ type: "concrete", section: { sdl: 1.0 } });
  const fb = (r) => r.checks.find((c) => c.name === "Freeboard under dead load").value;
  assert.ok(fb(b) < fb(a));
});

test("deeper water or softer ground needs longer piles", () => {
  const a = results.concrete, b = analyse({ type: "concrete", site: { seabed: -7 } });
  assert.ok(b.piles.toe < a.piles.toe);
});

test("equilibrium of a box matches the wall-sided formula at small heel", () => {
  const B = 3, D = 1, gw = 10.05, rects = [{ y0: -B / 2, y1: B / 2, z0: 0, z1: D }];
  const w = gw * B * 0.4, KG = 0.3, yg = 0.02; // draft 0.4 m, G 20 mm off the centreline
  const init = initial(rects, w, KG, gw);
  const eq = equilibrium(rects, w, yg, KG, gw);
  // small heel: tan θ = yg / GM (wall-sided, upright waterplane)
  const expected = Math.atan(yg / init.GM);
  assert.ok(Math.abs(Math.abs(eq.theta) - expected) / expected < 0.02, `${eq.theta} vs ${expected}`);
  assert.ok(Math.abs(init.T - 0.4) < 1e-6);
});

test("IFC export: header, one IfcPile per pile, unique GUIDs", () => {
  for (const k of KINDS) {
    const r = results[k];
    const ifc = exportIFC(r, { author: "test", now: new Date(0) });
    assert.match(ifc, /^ISO-10303-21;/);
    assert.match(ifc, /FILE_SCHEMA\(\('IFC4'\)\)/);
    assert.match(ifc, /END-ISO-10303-21;\s*$/);
    assert.equal((ifc.match(/IFCPILE\(/g) || []).length, r.piles.n);
    const ids = [...ifc.matchAll(/IFC[A-Z]+\('([0-9A-Za-z_$]{22})'/g)].map((m) => m[1]);
    assert.equal(new Set(ids).size, ids.length);
    assert.equal(exportIFC(r, { author: "test", now: new Date(0) }), ifc, "deterministic");
  }
  assert.equal(guid("a").length, 22);
  assert.match(guid("a")[0], /[0-3]/);
});

// ------------------------------------------------------------------ phase 2: layouts, moorings, earthquake, AS 3962:2020

const withP = (o) => analyse({ type: "concrete", ...o });

test("layouts: L, T and comb add a spine or head and keep every check sourced", () => {
  const single = results.concrete;
  for (const shape of ["L", "T", "comb"]) {
    const r = withP({ layout: { shape, berths: 30, arms: 3 } });
    assert.equal(r.layout.shape, shape);
    assert.ok(r.layout.totalWalk > (shape === "comb" ? 0 : single.layout.walkLen), `${shape} has more walkway`);
    if (shape === "T") assert.ok(r.layout.head && r.layout.head.modules >= 1);
    else assert.ok(r.layout.spine && r.layout.spine.modules >= 1);
    for (const c of r.checks) assert.ok(c.src, `${shape}: ${c.name} cites its source`);
  }
  const comb = withP({ layout: { shape: "comb", berths: 60, arms: 3 } });
  assert.equal(comb.layout.arms, 3);
  assert.ok(comb.layout.fairway >= 1.5 * comb.vessel.L - 1e-9, "auto arm spacing leaves a 1.5 L fairway");
  assert.ok(comb.checks.some((c) => c.name === "Fairway between arms" && c.pass));
});

test("chain moorings: catenary tension, chain on the bed, anchors in the IFC", () => {
  const r = withP({ mooring: { type: "chains" } });
  assert.equal(r.piles.type, "chains");
  assert.ok(r.piles.mbl / r.piles.gov.T >= 3 - 1e-9, "MBL / T ≥ FOS 3");
  assert.ok(r.piles.chainLen > r.piles.gov.s, "some chain lies on the bed");
  const ifc = exportIFC(r, { author: "test", now: new Date(0) });
  assert.equal((ifc.match(/IFCPILE\(/g) || []).length, 0);
  assert.ok((ifc.match(/\.PAD_FOOTING\./g) || []).length >= 2, "anchor blocks exported");
});

test("earthquake: a stronger hazard factor never lightens the piles", () => {
  const a = withP({ seismic: { on: true, Z: 0.08, site: "De" } }), b = withP({ seismic: { on: true, Z: 0.3, site: "Ee" } });
  const eq = (r) => r.piles.results.find((x) => /Earthquake/.test(x.combo.name));
  assert.ok(eq(a) && eq(b), "earthquake case present");
  assert.ok(eq(b).H >= eq(a).H, "larger kpZ, larger pile load");
  assert.ok(b.piles.Lreq >= a.piles.Lreq - 1e-9);
});

test("AS 3962:2020: accessible berths, gangway slope and width, Table 4.6 displacement", () => {
  const gen = results.concrete, acc = withP({ layout: { accessible: true } });
  assert.equal(gen.layout.slope, 4);
  assert.equal(acc.layout.slope, 8);
  assert.ok(acc.gangway.length >= gen.gangway.length, "accessible gangway is longer");
  assert.ok(acc.layout.gangwayW >= 1.2 && acc.layout.walkW >= 1.8);
  assert.ok(acc.checks.some((c) => /80 %/.test(c.name)));
  assert.ok(gen.vessel.disp >= 12 - 1e-9, "12 m boat at least the Table 4.6 12 t");
  assert.equal(withP({ vessel: { L: 30, kind: "yacht" } }).berth.V, 0.2);
});

test("IFC export carries the detailing: mesh, joint rods, guides", () => {
  const ifc = exportIFC(results.concrete, { author: "test", now: new Date(0) });
  assert.ok(/IFCREINFORCINGMESH\(/.test(ifc), "mesh");
  assert.ok(/\.THREADEDROD\./.test(ifc), "joint rods");
  assert.ok(/Guide G1/.test(ifc), "pile guides");
});

test("modular: a single layer cannot keep the chine under; the auto build-up can", () => {
  const one = analyse({ type: "modular", section: { layers: 1, ballast: 0 } });
  assert.ok(one.checks.some((c) => c.name === "Opposite chine stays submerged" && !c.pass));
  const r = results.modular;
  assert.equal(r.layout.auto.layers, 2);
  assert.ok(r.layout.auto.ballast >= 0 && r.layout.auto.ballast <= 3);
  assert.ok(r.floats.walkway.chine >= 0 && r.floats.finger.chine >= 0);
  assert.ok(r.layout.walkW <= 3.0, "keeps a usual width rather than widening");
  assert.ok(r.advice.some((a) => /two layers/.test(a.text)));
});

test("no width passes: the narrowest practical width is kept, not the widest", () => {
  const r = analyse({ type: "modular", section: { layers: 1, ballast: 0 } });
  assert.equal(r.layout.walkW, 2.5);
  assert.ok(r.advice.some((a) => /narrowest practical width/.test(a.text)));
});

test("piles: spacing is closed when no standard pile works, unless told not to", () => {
  const r = analyse({ type: "framed", piles: { type: "timber" } });
  assert.ok(r.piles.spacingClosed && r.piles.spacing < 12 && r.pass);
  assert.equal(r.project.piles.spacing, r.piles.spacing);
  const held = analyse({ type: "framed", piles: { type: "timber", autoSpacing: false } });
  assert.ok(held.piles.autoFailed && !held.piles.spacingClosed);
});

test("piles: shear is the largest along the pile, at least the load at the guide", () => {
  const r = results.concrete, c = r.checks.find((x) => x.name === "Pile shear");
  assert.ok(c.value >= Math.max(...r.piles.results.map((x) => x.H)) - 1e-9);
});

test("precast piles: ties add Vus and lift the shear capacity", () => {
  const a = analyse({ piles: { type: "concrete", auto: false, concrete: { lig: 0 } } });
  const b = analyse({ piles: { type: "concrete", auto: false, concrete: { lig: 12, ligS: 150 } } });
  assert.ok(b.piles.ps.phiV > 2 * a.piles.ps.phiV);
});

test("pile top level can be given and is checked", () => {
  const lo = analyse({ piles: { top: 2.0 } });
  const c = lo.checks.find((x) => x.name.startsWith("Pile top"));
  assert.equal(lo.piles.pileTop, 2.0);
  assert.equal(c.pass, false);
});

test("rowing / launching pontoon: 1.0 kPa stability, 125 mm freeboard, 85 % waterplane", () => {
  const r = analyse({ type: "framed", design: { use: "launching" } });
  const fb = r.checks.find((c) => c.group === "Main walkway" && c.name === "Freeboard to flotation, stability load");
  assert.equal(fb.limit, 0.125);
  assert.ok(r.checks.some((c) => c.name.startsWith("Float waterplane")));
  assert.ok(r.advice.some((a) => /notice/.test(a.text)));
});

test("options: 45 like-for-like variants, one marked current, each summarised", () => {
  const v = variants({});
  assert.equal(v.length, 45);
  assert.equal(v.filter((x) => x.current).length, 1);
  assert.ok(v.find((x) => x.current).key === "concrete:steel");
  const s = summarise(results.framed);
  assert.ok(s.pass && s.walkW > 0 && s.moor.massT > 0 && s.pontoonT > 0);
});

// ------------------------------------------------------------------ 1.3: gangway members, frames, fittings

test("gangway: welded aluminium is designed with heat-affected-zone strengths (heavier than bolted)", () => {
  const welded = results.concrete.gangwayDesign, bolted = withP({ gangway: { joints: "bolted" } }).gangwayDesign;
  assert.ok(welded.alu && welded.welded && !bolted.welded);
  const area = ([h, b, t]) => h * b - (h - 2 * t) * (b - 2 * t);
  assert.ok(area(welded.sel.chord) > area(bolted.sel.chord), "welded chords are larger");
  assert.ok(/Ftyw|HAZ|heat-affected/.test(welded.checks.map((c) => c.working.join(" ")).join(" ")));
});

test("gangway: every member, weld, the deck, hinge and rollers are checked and pass", () => {
  const g = results.concrete.gangwayDesign;
  const names = g.checks.map((c) => c.name).join("|");
  for (const n of ["Top chord", "Bottom chord", "Diagonals", "Posts", "Cross beams", "Plan bracing", "Diagonal end welds", "Post base welds", "Deck planks", "Hinge pin", "Roller axles", "Roller runway"]) assert.ok(names.includes(n), n);
  assert.ok(g.checks.every((c) => c.pass));
  assert.equal(g.members.length, 6);
  assert.ok(g.G >= g.sw.kPa - 1e-9, "dead load covers the designed self-weight");
  assert.ok(g.K.leU >= g.a * 1000 - 1e-6, "U-frame buckling length at least a panel");
});

test("gangway: a longer span needs a deeper or heavier truss, and steel works too", () => {
  const a = results.concrete.gangwayDesign, b = withP({ layout: { gangwayLength: 20 } }).gangwayDesign;
  const area = ([h, bb, t]) => h * bb - (h - 2 * t) * (bb - 2 * t);
  assert.ok(b.h * area(b.sel.chord) > a.h * area(a.sel.chord));
  const s = withP({ gangway: { material: "steel" } });
  assert.ok(s.pass && !s.gangwayDesign.alu);
});

test("framed: the frame is designed from its members and its stiffness is used on the water", () => {
  const r = results.framed, f = r.frames.walkway;
  assert.ok(f && f.stringer && f.joist && f.spacing > 0);
  assert.ok(Math.abs(r.floats.walkway.sec.EI - f.EI) < 1e-6, "module EI is the stringers' EI");
  assert.ok(!r.checks.some((c) => /supplier capacity/.test(c.name)));
  for (const n of ["Frame stringers: bending on the water", "Frame joists (cross members)", "Joist to stringer welds", "Finger stringers: root moment in plan"]) assert.ok(r.checks.some((c) => c.name === n), n);
  const st = analyse({ type: "framed", section: { frame: "timber" } });
  assert.ok(st.pass && st.frames.walkway.joined === "bolted");
  const bolted = analyse({ type: "framed", section: { frameJoints: "bolted" } });
  assert.ok(bolted.frames.walkway.stringer[0] * bolted.frames.walkway.stringer[2] < f.stringer[0] * f.stringer[2], "welded stringers are heavier (HAZ)");
});

test("chain fittings: shackles, padeye and anchor U-bar are designed", () => {
  const r = withP({ mooring: { type: "chains" } }), F = r.piles.fittings;
  assert.ok(F.shackle.mbsEnd >= 3 * F.T - 1e-9 && F.shackle.fits);
  assert.ok(F.padeye.u <= 1 && F.nib && F.nib.phiV >= F.T);
  assert.ok(F.ubar.phiN >= F.T && F.ubar.fits);
  const ifc = exportIFC(r, { author: "test", now: new Date(0) });
  assert.equal((ifc.match(/IFCDISCRETEACCESSORY\(/g) || []).length, 2 * 2 * r.piles.n, "a padeye and a shackle on every chain");
});

test("pile guides: root weld no larger than the wall, base plate and roller axle checked", () => {
  const G = results.concrete.guides;
  assert.ok(G.weld.weld.leg <= G.shs.t);
  for (const n of ["Pile guide arm root weld", "Pile guide base plate", "Pile guide roller axle and brackets"]) assert.ok(results.concrete.checks.some((c) => c.name === n && c.pass), n);
});

test("IFC export carries the gangway members and the frame", () => {
  const ifc = exportIFC(results.framed, { author: "test", now: new Date(0) });
  const g = results.framed.gangwayDesign;
  assert.ok((ifc.match(/Gangway G1 [LR] (Top chord|Bottom chord|Post|Diagonal)/g) || []).length >= 2 * g.truss.mem.length);
  assert.ok(/IFCRECTANGLEHOLLOWPROFILEDEF\(/.test(ifc));
  assert.ok(/stringer 1/.test(ifc) && /joist 1/.test(ifc));
});

// ------------------------------------------------------------------ 1.4: more design options

import { layoutGeometry } from "../pontoon_app/static/engine/geometry.js";
import { layoutOf, complete as completeP } from "../pontoon_app/static/engine/project.js";

const kindsOf = (r) => layoutGeometry(r).items.reduce((m, it) => ((m[it.kind] = (m[it.kind] || 0) + 1), m), {});

test("ground: a rock layer under sand gives a rock socket at least 2D long, and the pile still passes", () => {
  const r = withP({ piles: { soil: { n: 2, type: "sand", h: 3, l2: { type: "rock", ucs: 5, rqd: 50 } } } });
  assert.ok(r.piles.prof.rockTop !== null);
  assert.ok(r.piles.socket >= 2 * r.piles.ps.D - 1e-9, `socket ${r.piles.socket}`);
  assert.ok(r.checks.filter((c) => c.group === "Piles").every((c) => c.pass));
});

test("ground: clay over sand is designed with the general mechanism", () => {
  const r = withP({ piles: { soil: { n: 2, type: "clay", su: 20, h: 2, l2: { type: "sand", phi: 34, gamma: 9.5 } } } });
  assert.ok(r.piles.govGeo.brom.general);
  assert.ok(r.checks.some((c) => c.name === "Lateral ground resistance"));
});

for (const t of ["hpile", "frp", "cfst"]) {
  test(`piles: ${t} is designed, cited and exported`, () => {
    const r = withP({ piles: { type: t } });
    assert.equal(r.piles.ps.kind, t);
    const bend = r.checks.find((c) => c.name === "Pile bending");
    assert.ok(bend && bend.src.length > 5);
    const ifc = exportIFC(r, { author: "test", now: new Date(0) });
    assert.equal((ifc.match(/IFCPILE\(/g) || []).length, r.piles.n);
    if (t === "hpile") assert.ok(/IFCISHAPEPROFILEDEF\(/.test(ifc));
  });
}

test("piles: a concrete-filled tube is stiffer and stronger than the same tube hollow", () => {
  const c = withP({ piles: { type: "cfst", auto: false, cfst: { d: 457, t: 12.7, fc: 40 } } }).piles.ps;
  const s = withP({ piles: { type: "steel", auto: false, d: 457, t: 12.7 } }).piles.ps;
  assert.ok(c.EI > s.EI && c.phiM > s.phiM);
});

for (const a of ["block", "screw", "drag"]) {
  test(`moorings: chains with ${a} anchors pass and draw`, () => {
    const r = withP({ mooring: { type: "chains", anchor: a } });
    assert.equal(r.piles.block.kind, a);
    assert.ok(r.checks.filter((c) => c.group === "Moorings").every((c) => c.pass), r.checks.filter((c) => c.group === "Moorings" && !c.pass).map((c) => c.name).join());
    const k = kindsOf(r);
    assert.equal(k.chain, k.anchor);
  });
}

test("moorings: elastic lines are solved and checked; a small tide range passes", () => {
  const r = withP({ mooring: { type: "elastic" }, site: { HAT: 0.8, LAT: 0, surge: 0.2, slr: 0.2 } });
  assert.equal(r.piles.type, "elastic");
  for (const n of ["Sway in service (elastic lines)", "Reserve buoyancy with the line pull"]) assert.ok(r.checks.some((c) => c.name === n), n);
  assert.ok(r.checks.filter((c) => c.group === "Moorings").every((c) => c.pass));
  const k = kindsOf(r);
  assert.ok(k.line > 0 && k.line === k.anchor);
});

test("moorings: fixed arms to a quay pass, berth on one side, and export as struts with the quay wall", () => {
  const r = withP({ mooring: { type: "arms" } });
  assert.equal(r.layout.sides, 1);
  assert.ok(r.checks.filter((c) => c.group === "Moorings").every((c) => c.pass));
  assert.ok(r.piles.th <= (30 * Math.PI) / 180 + 1e-9);
  const ifc = exportIFC(r, { author: "test", now: new Date(0) });
  assert.ok(/\.STRUT\./.test(ifc) && /IFCWALL\(/.test(ifc));
});

test("pontoons: steel box and steel tubes pass with their defaults", () => {
  for (const form of ["box", "tubes"]) {
    const r = analyse({ type: "steel", section: { form } });
    assert.ok(r.pass, `${form}: ${r.checks.filter((c) => !c.pass).map((c) => c.name).join("; ")}`);
    assert.equal(r.floats.walkway.sec.parts.form, form);
  }
});

test("uses: a ferry landing berths alongside with the 5 kPa crowd and no fingers", () => {
  const r = withP({ design: { use: "ferry" } });
  assert.ok(r.layout.alongside && !r.layout.fingers);
  assert.equal(kindsOf(r).finger, undefined);
  assert.ok(r.pass, r.checks.filter((c) => !c.pass).map((c) => c.name).join("; "));
  assert.ok(r.berth.V >= 0.4);
});

test("uses: a jet ski dock gets a drive-on port per craft, sized for a 3.5 m craft", () => {
  const r = withP({ design: { use: "jetski" } });
  assert.ok(r.layout.ports);
  assert.equal(r.vessel.L, 3.5);
  const k = kindsOf(r);
  assert.equal(k.boat, r.layout.berths);
  assert.ok(r.pass, r.checks.filter((c) => !c.pass).map((c) => c.name).join("; "));
});

test("uses: a work pontoon carries the owner's deck load", () => {
  const base = withP({ design: { use: "work" } }), heavy = withP({ design: { use: "work", workUdl: 10 } });
  assert.ok(base.pass);
  // 10 kPa is more than the default 1.0 m concrete shell can float: the reserve check says so
  assert.ok(!heavy.checks.find((c) => c.group === "Main walkway" && c.name.startsWith("Reserve buoyancy")).pass);
});

test("layouts: U-shaped marina has two arms and a head; a drawn layout follows its runs", () => {
  const U = withP({ layout: { shape: "U" } });
  assert.equal(U.layout.arms, 2);
  assert.ok(U.layout.head && U.pass);
  const path = [[0, 0], [0, -60], [45, -60]];
  const c = withP({ layout: { shape: "custom", path } });
  assert.equal(c.layout.runs.length, 2);
  const walks = layoutGeometry(c).items.filter((it) => it.kind === "walkway");
  assert.ok(walks.some((w) => w.along === "y") && walks.some((w) => w.along === "x"));
  assert.ok(c.pass);
});

test("gangway: every alloy designs; a short span becomes a beam gangway, exported member by member", () => {
  for (const alloy of ["6061-T6", "6063-T6", "6351-T6", "6082-T6", "5083-H111"]) {
    const g = withP({ gangway: { alloy } }).gangwayDesign;
    assert.ok(g.checks.every((c) => c.pass), alloy);
  }
  const r = withP({ site: { HAT: 1.2 }, layout: { gangwayLength: 6.5, gangwayLanding: 2.0 } });
  assert.equal(r.gangwayDesign.type, "beam");
  assert.ok(r.gangwayDesign.checks.every((c) => c.pass));
  const ifc = exportIFC(r, { author: "test", now: new Date(0) });
  assert.ok(/stringer/.test(ifc) && /IFCRAILING\(/.test(ifc));
});

test("geometry: every item of every new option is finite", () => {
  const cases = [{ type: "steel", section: { form: "tubes" } }, { mooring: { type: "elastic" } }, { mooring: { type: "arms" } }, { design: { use: "jetski" } }, { layout: { shape: "U" } }, { layout: { shape: "custom" } }, { piles: { type: "hpile" } }];
  for (const p of cases) {
    for (const it of layoutGeometry(withP(p)).items) {
      const nums = JSON.stringify(it, (k, v) => (k === "section" ? undefined : v)).match(/-?\d+(\.\d+)?(e-?\d+)?|null|NaN/g) || [];
      assert.ok(!nums.includes("NaN"), `${JSON.stringify(p)} ${it.name}`);
    }
  }
});

// 4. Construction drawings (PT-000 to PT-600): every option builds, the PDF and DXF are well formed,
//    and the drawings, the IFC and the calculation agree on the designed sizes.
const plain = (r) => JSON.parse(JSON.stringify(r, (k, v) => (typeof v === "function" ? undefined : v)));
function sheetsOK(sheets, label) {
  assert.equal(sheets.length, 8, label);
  for (const s of sheets) {
    for (const e of s.ents) {
      const nums = [...(e.p || []), ...(e.pts || []).flat(), e.r ?? 0, e.h ?? 0];
      assert.ok(nums.every(Number.isFinite), `${label} ${s.no} ${e.t} ${e.s || ""}`);
      if (e.t === "x") assert.ok(!/NaN|undefined|Infinity/.test(e.s), `${label} ${s.no}: ${e.s}`);
    }
  }
}

test("drawings: every type × mooring option and every layout builds eight clean sheets", () => {
  const extra = [{ layout: { shape: "comb" } }, { layout: { shape: "L" } }, { layout: { shape: "T" } }, { layout: { shape: "U" } }, { layout: { shape: "custom" } },
    { layout: { berthing: "alongside" } }, { design: { use: "jetski" } }, { design: { use: "ferry" } }, { type: "steel", section: { form: "tubes" } },
    { piles: { type: "concrete", concrete: { shape: "round" } } }, { mooring: { type: "chains", anchor: "screw" } }, { mooring: { type: "chains", anchor: "drag" } },
    { mooring: { type: "elastic" } }, { mooring: { type: "arms" } }, { gangway: { type: "beam" } }, { layout: { accessible: true } }];
  const all = [...variants({}).map((v) => [v.key, v.project]), ...extra.map((p) => [JSON.stringify(p), p])];
  for (const [label, p] of all) {
    const r = plain(analyse(p)); // the page draws from the worker's copy, without functions
    sheetsOK(buildSheets(r, { version: "test", date: "2026-01-01" }), label);
    assert.ok(schedulesCSV(r).length > 100, label);
  }
});

test("drawings: the PDF has a valid cross-reference table and one page per sheet", () => {
  const sheets = buildSheets(analyse({}), { date: "2026-01-01" });
  const pdf = toPDF(sheets), txt = new TextDecoder("latin1").decode(pdf);
  assert.ok(txt.startsWith("%PDF-1.4") && txt.trimEnd().endsWith("%%EOF"));
  assert.equal((txt.match(/\/Type \/Page\b/g) || []).length, 8);
  const sx = +txt.match(/startxref\s+(\d+)/)[1];
  assert.equal(txt.slice(sx, sx + 4), "xref");
  const n = +txt.slice(sx).match(/xref\s+0 (\d+)/)[1];
  const offs = [...txt.slice(sx).matchAll(/(\d{10}) 00000 n/g)].map((m) => +m[1]);
  assert.equal(offs.length, n - 1);
  offs.forEach((o, i) => assert.ok(txt.slice(o).startsWith(`${i + 1} 0 obj`), `object ${i + 1} at ${o}`));
});

test("drawings: the DXF is R12 with the layers, and sheets sit side by side", () => {
  const sheets = buildSheets(analyse({}), { date: "2026-01-01" });
  const dxf = toDXF(sheets).replace(/\r\n/g, "\n");
  assert.ok(dxf.startsWith("0\nSECTION") && dxf.trimEnd().endsWith("EOF"));
  assert.ok(/AC1009/.test(dxf));
  for (const L of ["S-PONT", "S-PILE", "S-DIMS", "S-TITLE"]) assert.ok(dxf.includes(`\n2\n${L}\n`), L);
  const xs = [...dxf.matchAll(/\n10\n(-?[\d.]+)\n/g)].map((m) => +m[1]);
  assert.ok(Math.max(...xs) > 7 * 841, "eight A1 sheets in a row");
  assert.ok(toSVG(sheets[1]).startsWith("<svg"));
});

test("drawings: mesh is the lightest AS/NZS 4671 SL mesh with enough area", () => {
  assert.equal(meshFor(252).name, "SL92");
  assert.ok(meshFor(252).area >= 252);
  assert.equal(meshFor(179).name, "SL72");
  assert.equal(meshFor(400).name, "SL81");
  assert.ok(meshFor(393).area >= 393);
});

test("drawings: piles are drawn and modelled at the designed size, not the input size", () => {
  const r = analyse({});
  const P = pileParams(r);
  assert.equal(P.d, r.piles.size.d);
  assert.equal(P.t, r.piles.size.t);
  const ifc = exportIFC(r, { now: new Date(0) });
  assert.ok(ifc.includes(`${(P.d / 2000).toString().replace(/0+$/, "")}`) || ifc.includes(String(P.d / 2000)));
  assert.ok(ifc.includes(`'${meshFor(+r.project.section.mesh).name}'`), "IFC mesh name matches the drawings");
  const pile = buildSheets(r, { date: "2026-01-01" })[4];
  assert.ok(pile.ents.some((e) => e.t === "x" && e.s.includes(r.piles.ps.desc.slice(0, 12))), "pile section is labelled with the designed size");
});
