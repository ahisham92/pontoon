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

test("options: 16 like-for-like variants, one marked current, each summarised", () => {
  const v = variants({});
  assert.equal(v.length, 16);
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
