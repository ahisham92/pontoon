# Pontoon

Floating pontoons and their guide piles, designed to Australian Standards, in the browser.
Mounted in the Project_Management site at `/pontoon/`, behind the site sign-in.

Pick the pontoon type and the boat, and the app sizes the rest: the walkway and finger
widths that pass every floating check, the lightest guide pile from the catalogue that
passes, its embedment, and the gangway. Every input has a default, so a first answer
comes from nothing more than the boat length and the number of berths.

## What it designs

| Type | Model |
|---|---|
| Concrete (EPS-cored) | concrete shell on an EPS core, AS 3600 strain-compatibility section |
| Framed | aluminium, steel or timber frame on HDPE floats |
| Modular | HDPE cube floats, one or two layers, with ballast if needed (chosen for you) |
| Wave attenuator | deep ballasted concrete box, Macagno transmission |
| Steel | welded steel box (hull girder with effective widths, plates, stiffeners) or steel tubes under a frame and deck (AS 4100) |

Uses: marina berths between fingers, ferry / passenger landings (alongside berthing, 5 kPa crowd
to AS/NZS 1170.1 C5, 0.4 m/s berthing), jet ski docks (a drive-on port per craft), work / service
pontoons (owner's deck load and point load, berthing alongside), and rowing / launching pontoons.

Layouts: one straight arm, an arm with a landward walkway (L), an arm with a T-head, several
arms off a spine walkway (comb) with the AS 3962 fairway between them, a U (two arms joined by a
head), or a layout you draw on a plan, run by run. General or accessible marina berths.

Moorings:
- Guide piles: steel CHS (AS 4100, corrosion allowance), steel H-piles (AS/NZS 3679.1 UCs, major
  axis across the arm, lateral-torsional buckling), concrete-filled steel tubes (AS/NZS 2327 plastic
  section), FRP composite tubes, hollow or filled (ACI 440.1R, ASCE LRFD pre-standard, supplier's
  values), precast concrete square or round (AS 3600) or round timber (AS 1720.1).
- Ground: one to three layers of sand, clay or weak rock. One soil layer uses Broms; layered ground
  and rock use the general limit-equilibrium mechanism with Reese (1997) for rock, and a rock socket
  of at least 2D when the toe reaches rock. φg from AS 2159.
- Chains (catenary, corrosion, FOS 3), or elastic mooring lines (solved for the offset, rated load,
  sway at SLS, reserve buoyancy with the line pull), to concrete blocks, screw anchors (individual
  bearing method) or drag anchors.
- Fixed arms to a quay wall: pinned CHS struts, slope at the extreme levels, hinge pins and anchors.

Gangway: truss or, for short spans, a beam gangway (two RHS stringers), in aluminium 6061-T6,
6063-T6, 6351-T6, 6082-T6 or 5083-H111, or galvanised steel; chosen for you when left on Auto.

## Comparing options

The **Compare options** tab designs the same boats, site and layout as every pontoon type on
every mooring (45 options: five pontoon types on nine moorings), each with its own widths, cube build-up and lightest pile, and lists
which pass, the highest ratio, the widths, the pontoon weight, the mooring and its material.
**Use** switches the project to that option.

## What is chosen for you

- Walkway and finger widths: the narrowest that passes every floating check. When no width passes
  (widening does not cure a light pontoon's chine), the usual width is kept and the reason shown.
- Modular build-up: one layer of cubes, then two, then two with ballast low in the cubes.
- Piles: the lightest standard size; if none works, the spacing is closed 1 m at a time down to 4 m
  (switch "close the spacing" off to hold yours).
- Use: marina berths, or rowing / launching pontoons (AS 3962 Cl 4.13.2.2: 1.0 kPa stability load,
  125 mm freeboard, floats under at least 85 % of the deck).

## The checks

- **AS 3962:2020** loads and limits: dead-load freeboard, flotation reserve, stability load
  (exact heeled equilibrium of the clipped section), opposite chine, 4.5 kN corner load,
  live load, the Cl 4.2 combinations, wind, current, waves, debris, berthing (Table 4.6
  displacements), Tables 3.1 to 3.5 for boats, walkways and gangways, pile heights (Cl 4.14)
  and the 25 year minimum life (Cl 4.16).
- **AS/NZS 1170.0, 1170.2, 1170.4**: return period from design life and importance, regional
  wind speed, and the earthquake spectrum acting on the piles.
- **AS 4997**: design working life by category and a serviceability pile deflection check.
- **Connections**: module joint and finger root rods (AS 4100 Cl 9.3.2); SHS pile guide frames
  with their root welds (leg no larger than the wall), base plates and roller axles.
- **Gangway, member by member**: two Pratt side trusses solved by the stiffness method for full,
  half-span and moving point loads (AS 3962 Cl 4.5), AS/NZS 1170.1 handrail loads and wind through
  plan bracing. Chords, posts, diagonals, cross beams and bracing are each the lightest section
  that passes. Welded aluminium uses the heat-affected-zone strengths (6061-T6 Ftyw 105 MPa,
  AS/NZS 1664.1 Section 7) wherever a weld is on a member, so a welded gangway is not undersized;
  a bolted aluminium or galvanised steel gangway is designed too. The top chord's buckling length
  comes from the U-frame stiffness. Also checked: welds, deck planks, the shore hinge (pin, lugs,
  clevis, weld, anchors), the rollers (axle, wheel rating, runway length over the tide), L/300
  deflection, 3 Hz frequency, and the dead load against the designed self-weight.
- **Framed pontoons**: the frame is designed from its members: two stringers carry the module's
  bending on the water (their EI is used for it), joists span between them, and the deck spans
  between joists at the widest spacing that works. Aluminium (welded or bolted), galvanised
  steel or hardwood; fingers also carry their root moment in plan.
- **Chain fittings**: bow shackles at both ends (MBS after corrosion), a padeye, weld and bolts on
  the pontoon (with the punching check of a cast-in nib for concrete pontoons) and the anchor
  block U-bar.
- **Structure**: each module as a beam on the hydrostatic (Winkler) spring, by finite elements.
- **Piles**: elastic pile on a Winkler subgrade for M* and deflection; Broms for capacity.
- **Motion**: heave, pitch, roll and flexural modes with added mass, arm sway and pile modes,
  with a warning when a period sits near the design wave period.

Every check carries its clause, value, limit, ratio and the working with the numbers in.
The Report button prints all of it.

## Verification

`engine/verify.js` runs the engine against 37 independent closed-form answers (beam theory,
Hetényi, free–free vibration, wall-sided formula, linear wave theory, AS 4100, AS 3600 (bending and shear with ties), Broms,
AS/NZS 1170.2, AS 1170.4 and AS 2159 tables, chain catenary, AS 4100 bolts, AS 3962:2020 tables, the layered-ground mechanism
against Broms, Reese weak rock, H-pile properties, the concrete-filled tube plastic moment, FRP
tubes, the steel box girder and screw anchors). They run in the app (Verification tab) and in CI.
Values to confirm before issue are listed in the Design basis tab.

## Revit

**Revit (IFC)** downloads an IFC4 model: pontoon modules and fingers as `IfcSlab`, piles as
`IfcPile` (with reinforcement for precast piles), the gangway member by member (chords, posts,
diagonals and cross beams as `IfcMember` with hollow profiles, an `IfcPlate` deck, hinge pins and
roller axles), framed pontoon stringers and joists as `IfcMember`, deck mesh as
`IfcReinforcingMesh`, joint rods as `IfcMechanicalFastener`, pile guides and chains as
`IfcMember`, chain padeyes and shackles as `IfcDiscreteAccessory`, and anchor blocks as
`IfcFooting`; H-piles on I-shape profiles, screw anchors, elastic lines with their riser chains,
mooring arms as struts with the quay wall, steel pontoons, and the beam gangway's stringers,
posts and handrails; each with a `PT_Design` property set (sizes, levels, governing ratios). The files
pass the IfcOpenShell schema validator. In Revit: Insert → Link IFC.
The IFC uses the same designed pile size and SL mesh as the drawings below.

## Drawings

**Drawings** (topbar button or tab) builds a set of A1 construction sheets from the calculation, with
a generic title block (project, drawing number, revision, status, drawn, checked, scale):

| Sheet | Content |
|---|---|
| PT-000 | Cover: drawing list, design criteria, general notes, key plan |
| PT-100 | General arrangement plan: modules, fingers, berths, piles or anchors or arms with marks, gangway, setting-out dimensions, section marks |
| PT-101 | Elevation along the walkway and cross-section A-A, with tide levels, seabed and pile toes or mooring lines |
| PT-200 | Pontoon sections (concrete or attenuator shell with EPS and mesh, framed, modular, steel box or tubes) and the module plan with joint rods |
| PT-300 | Guide piles (typical pile, section with reinforcement or wall, schedule), or chain/elastic moorings (true-scale elevation, padeye, anchor detail, schedule), or mooring arms (three tide positions, plan, schedule) |
| PT-400 | Gangway: truss or beam elevation, plan, section, shore hinge and landing rollers, member table |
| PT-500 | Connections: module joints, finger roots, pile guide frames |
| PT-600 | Schedules: quantities, reinforcement and members |

Downloads: **PDF** (all sheets, vector), **DXF** (AutoCAD R12, one layer per element such as S-PONT,
S-PILE, S-REBAR and S-DIMS, all sheets side by side or one sheet at a time; in Revit use Insert →
Import CAD into a drafting view) and the schedules as **CSV** with every pile, anchor or arm
coordinate. Status, revision, drawing prefix and names are kept with the project. Scales are the
AS 1100 preferred scales; levels are RL to the chart datum used in the calculation.

## Running it

```bash
pip install -r requirements-dev.txt
PONTOON_DEV_ACCOUNT=me python -m pontoon_app   # http://127.0.0.1:5058
node --test tests/engine.test.mjs              # engine
python -m pytest -q                            # server (also runs the engine tests)
```

In the site, the app lives in `pontoon_app/` and is mounted by `app/pontoon_door.py`.
