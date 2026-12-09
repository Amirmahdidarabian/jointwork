# Jointwork | BIM element library and survey coordinates

## Google AI Studio implementation brief

Extend the **existing Jointwork** project. Inspect its routes, viewer, IFC parser, data store, permission checks and procurement flow before changing them. Preserve Persian RTL and reuse the current visual and architecture conventions. Build actual supported behavior, not static mockups, fabricated models or unsupported native format “conversion.” If a dependency is missing, expose that limitation rather than simulating success.

### Industry reference and vocabulary

| Jointwork concept | Revit precedent | Archicad precedent | Product rule |
|---|---|---|---|
| دیوار، تیر، ستون، دال | Wall/floor use system families; beams and structural columns commonly use loadable families. | Built-in construction tools with Tool Settings and category-specific inputs. | The four categories have constrained native authoring recipes. Do not label every category as an external family file. |
| تیپ و نمونه | Family types and type parameters are shared; instance parameters can differ. | Tool configuration can reference project attributes; same construction tool is not itself a shared Revit type. | Type is a shared definition; instance is a specific placement. Keep both explicit. |
| قالب و کتابخانه | Family templates define context and parameters; loadable content is placed in projects. | Library Objects are placeable content, separate from construction tools. | Versioned Jointwork parametric templates and validated library bundles only; no RFA/GDL execution claim. |
| مقطع و ساختار مرکب | Type-based wall/floor assembly or suitable loadable shape. | Complex Profile is a section; Composite is a layer stack. Both are reusable attributes. | Do not equate profile, material, composite, template or type. |
| موارد دلخواه | Reusable defaults are separate from placed objects. | Favorites store selected tool settings. | Favorite is an optional input preset, not a live shared type or a cloned element. |
| مبدأ | Internal, project/base-point and survey/shared coordinates are distinct. | Project Origin, movable User Origin and Survey Point are distinct. | Separate fixed geometry frame, project engineering coordinates, per-user convenience zero and surveyed alignment. |

## Screens and controls

1. **مدل و لایه‌ها**: existing viewer with native elements, linked IFC revisions, box/point selection, eye and lock, layer-set selector, and coordinate readout. Imported elements are clearly marked **مرجع IFC / فقط‌خواندنی**.
2. **کتابخانه المان‌ها**: tabs **تیپ‌ها، قالب‌های پارامتریک، مصالح و مقاطع، موارد دلخواه**; four category filters, name/code search, type/revision/owner metadata, and geometry preview. Buttons **تیپ جدید، تکثیر تیپ، ویرایش تیپ، انتشار، بایگانی، افزودن به موارد دلخواه**.
3. **ویرایش المان**: inspector groups **مشخصات نمونه، مشخصات تیپ، هندسه، طبقه و تراز، مصالح، لایه، متره و منبع**. In a multi-selection, display mixed values; only explicitly edited compatible fields are written.
4. **مبدأ و مختصات**: **مبدأ داخلی، مبدأ پروژه، مبدأ موقت کاربر، مرجع نقشه‌برداری**. Actions **انتخاب نقطهٔ معلوم، تنظیم نقطهٔ صفر، تخصیص مختصات نقشه‌برداری، پیش‌نمایش، تأیید، بازگردانی**.
5. **ورود IFC و گزارش اعتبارسنجی**: extend the current route; show **در حال پردازش، آماده، بخشی قابل‌خواندن، نامعتبر یا پشتیبانی‌نشده** with schema, unit, parsed/georeferenced status and warnings.

Keep RTL text but isolate GUID, EPSG, coordinate tuples and units with LTR spans. Accept Persian and Arabic digits with unambiguous separators; preserve sign, reject invalid/ambiguous values instead of substituting zero.

## Records, behavior and validation

- **ElementTemplate**: stable ID, scope, category, revision, parameter schema, allowed typed formulas/constraints, and supported geometry recipe. Templates do not parse external model files.
- **ElementType and TypeRevision**: compatible category and template, typed defaults, material/composite/profile references, published/draft/archive status, project scope, revision, author. Archived types cannot be placed again, but existing references remain. Block deleting a referenced type.
- **ElementInstance**: stable project ID, category, type link and revision policy, instance parameters, story/level, layer, internal geometry recipe inputs and computed revision. Store geometry in a canonical internal frame. Do not persist renderer offsets.
- **Attributes**: material has an independent identity and appearance; Composite is an ordered stack of positive-thickness skins with material and role; Profile is a closed section with a defined origin, non-self-intersecting outer ring and optional compatible holes. Limit each attribute to valid types.
- **Favorite**: owner/scope, category, type/revision reference and explicitly whitelisted parameter defaults. Never clone element IDs, host IDs, placed geometry, coordinates or historical quantities.
- **Layer / LayerSet**: stable, project-scoped; visibility is view-specific; edit lock is enforced on the server, not only buttons. Layers are not IFC classes, stories or authorization groups. Hiding a layer must not silently alter total quantities; quantity views use explicit filters.
- **SourceModel / ImportRevision / SourceElement / QuantityEvidence**: immutable source bytes and checksum; parser and version; IFC class and GUID; unit, value and provenance. Use source model + file revision + GlobalId for lookup. STEP express IDs are local to the file. Flag duplicate GUIDs within a file instead of silently merging.
- **CoordinateRevision**: internal anchor point, declared target coordinates, scale convention, rotation, horizontal CRS, vertical datum/status, tolerance, author, source and approval revision. Preserve original IFC coordinate metadata separately from user mapping.

**Click behavior.** New Type opens category/template selection and draft parameters. Preview validates but does not mean publish or place. Duplicate produces a new type ID without changing any existing element unless the user separately confirms reassignment. Edit Type first shows affected instances; drafts change none. Publishing can update instances following that type, with pinned instances left untouched if this mode is implemented. If persistence cannot support both policies safely, ship one explicit policy, documented and tested. Switching instance type preserves compatible placement and fields, blocks incompatible categories and flags losses before save. Editing an instance never changes its definition or neighbors. Geometry and derived quantities must update atomically or clearly become stale pending recalculation. Importing a library shows dependencies/revisions and requires merge/duplicate/skip decisions; inputs cannot execute arbitrary code.

| Category | Shared type parameters | Instance placement | Minimum geometry and checks |
|---|---|---|---|
| **دیوار** | Material with positive thickness or valid Composite; default alignment. | Straight: first click starts preview, second fixes endpoint, Finish commits, Esc clears draft. Story, offset, height or top constraint, alignment and flip as supported. | Reject coincident endpoints, invalid top and thickness. Report center/reference length, gross side area and volume with method. Subtract openings only when modeled and computed. |
| **تیر** | Rectangle or supported closed Profile, material and default alignment. | Pick distinct endpoints, level/offset, slope and roll only if supported; show axis preview. | Reject zero span and invalid cross-section. Distinguish axis and finished/cut length. Section × length only for qualifying straight uncut extrusion. |
| **ستون** | Positive rectangle/circle dimensions or supported section, material. | Pick insertion point, then base/top level or height, offsets and rotation; show ghost before Finish. | Reject invalid height, unsupported slope and zero/negative dimensions. Derived gross section/height/volume only where justified. |
| **دال** | Constant positive thickness or validated Composite. | Draw or select boundary, level/offset, optionally interior holes. Explicitly close and Finish; Esc discards. | Reject self-crossing, zero area and invalid holes; report true polygon area, subtract valid holes, apply thickness only for qualifying geometry. |

Use canonical SI (m, m², m³) and explicit conversion at the boundary. Never pass a visual bounding-box dimension into a priced quantity. Preview, Finish, Cancel, Undo and stale recalculation have separate visible states. Store actor/revision and changed inputs. Curves, joins, hosted cuts, complex sweeps, slants and compound intersections are separate features, not claimed by a basic MVP.

## IFC model/version import and real quantity evidence

1. Preserve original bytes, checksum and import version; validate payload, schema and parser capabilities. Record actual parser version and whether shape, placements, units, properties, quantities and georeference were read. Unauthorized/unsupported/invalid/timed-out processing must show explicit states. Native RVT or PLN uploads must not generate sample walls, dimensions, schedules or costs. Show **از نرم‌افزار مبدا خروجی IFC بگیرید**. Existing demonstration fixtures must be excluded from production costing.
2. Use the real IFC path in the current app. Preserve IFC class/model hierarchy, GUID, source type, available properties, units and placement. Preserve unknown classifications; do not guess a wall. Warn on unresolved unit, placement or geometry and block affected quantities. Read-only references can have Jointwork notes/visibility without editing the original file. Any future “convert to native” command requires an explicit capability, per-element preview, new native ID, original back-reference and loss warning.
3. Each row labels which value it is (length, gross/net side/plan area, gross/net volume, count), raw value/unit, normalized value/unit, source element and revision. Provenance choices: **مقدار IFC** (set and quantity name), **محاسبه از هندسه** (algorithm, representation and revision), **ثبت دستی** (actor, reason and evidence), **ناموجود/نامعتبر**. Keep exported and calculated values separately when both exist and show discrepancies; never silently replace one. If value or semantics are unknown, exclude it rather than setting zero. IFC base quantities and library bill-of-material quantities are distinct from procurement metrics.
4. Keep old evidence for audit. When geometry, version or mappings change, block stale evidence from invoice matching until recomputed and validated. Any override requires authorization and audit; exports include units, semantics, version, status and evidence ID. Test real public IFC4 files with known GUID and dimensions before claiming extraction quality.

## Coordinate design: define 0,0,0 without moving geometry

| Frame | Role |
|---|---|
| **مبدأ داخلی** | Immutable origin/basis where all native vertex and placement data live. |
| **مبدأ پروژه** | Project-local engineering frame for drawing readouts, established from a known point by an authorized editor. |
| **مبدأ موقت کاربر** | Session/user-only offset for drafting and measurement; resettable, not exported, not applied to others. |
| **مرجع نقشه‌برداری** | Survey control alignment in a declared horizontal CRS or explicit local grid and a vertical datum/status; large E,N,H remain metadata transformed from internal coordinates. |

A known point can simultaneously read as **(0,0,0) in project coordinates** and **(E,N,H) in survey coordinates**. Neither action relocates model objects, changes quantities or rewrites an IFC. A viewport floating origin only improves precision; it is not a persisted or surveyed frame.

1. Open **مبدأ و مختصات** and choose **این نقطه، مبدأ پروژه باشد** or **تخصیص مختصات نقشه‌برداری به نقطه**. Pick exact endpoint, vertex, grid intersection or valid known coordinates; show snap type/source and canonical internal XYZ. If Z is unresolved in plan, require a level or entered Z.
2. Project zero sets that anchor to project XYZ = (0,0,0), retaining project orientation unless expressly changed. Survey mode takes measured E/N/height, units, horizontal CRS identifier or explicit local grid, and vertical datum/status/source. For orientation, accept an explicit angle with documented convention or two known horizontal points and a residual check. One point fixes translation but cannot solve rotation; retaining a prior angle must be visible. Show Project North vs Grid North; true north/CRS reprojection and orthometric-to-ellipsoid conversion are not implied.
3. Implementation convention: right-handed, positive θ is counterclockwise looking down from +Z. Given canonical internal query p, picked internal anchor a and prescribed target q, compute **target(p) = q + s · Rz(θ) · (p − a)**. Inverse: **internal(t) = a + Rz(−θ) · (t − q)/s**. Scale s is only a supported conversion, usually 1 for metre-normalized frames. Height is q.z + s(p.z − a.z). Do not introduce arbitrary scaling, axis-swapping, geoid correction or reprojection. Convert a supplied bearing only using an explicit convention and show input basis.
4. Preview origin marker, before/after coordinates for anchor and test point, angle convention, units, CRS and residual. Contradictory check points beyond project tolerance prevent publish or leave the draft unresolved. Save as revision via expected-version writes; authorized rollback restores readouts, not geometry. Model vertices, placements, level elevations in the internal frame, quantities and original IFC bytes/hashes must stay unchanged.
5. Where supported, discover IFC IfcMapConversion/IfcProjectedCRS or the parser's verifiable equivalent and display source mapping independently. Offer one explicit alignment decision. Never double-apply offset or rotation. If absent/ambiguous, show **زمین‌مرجع نامشخص** rather than claiming survey coordinates. If secure authoring/export or reprojection is not available, report it as such.
6. Test fixture: internal anchor a=(10,20,2) m; survey q=(500000,4000000,120) m; θ=+90° under the convention above. Internal p=(13,24,3) m maps to survey (499996,4000003,121) m. Verify inverse within 1 mm, plus hashes/quantities unchanged. Define the anchor as project zero and verify survey q is unaffected.

## Acceptance and delivery

- **Type vs. instance:** two native walls follow one type; endpoint/offset change stays isolated; type draft changes nothing; publish updates only intended tracking instances. Repeat with Duplicate and Favorite; apply to existing only via explicit compatible targets. Test stale expected revision.
- **Geometry:** verify analytical gross quantities for one simple wall, beam, column and slab; reject zero spans/invalid top/negative thickness/self-crossing boundary; check hole accounting when supported. Esc writes nothing; Undo restores the exact committed scope.
- **Layer/scope:** hiding in one view does not change another view or project totals; locked edits blocked both via UI and server; users outside the project cannot read types, file payloads, coordinates or evidence. Reuse existing auth and audit.
- **IFC/quantity:** public IFC4 sample reaches a verifiable GUID, native file test is rejected, set-based and geometry-derived values remain independent, missing values never go to costing, stale or duplicate-import workers cannot override current data.
- **Coordinates:** check numerical fixture, inverse, nonzero altitude/rotation, negative local values, mm/ft UI conversions, incomplete plan pick and incompatible second benchmark; project/readout rollback changes no element; temporary zero affects just one user. Save and reload. If real export is offered, independently verify IFC mapping survives round-trip without double transformation.
- **Persistence/deploy:** document current storage behavior and verify in a fresh restart before claiming durability. Report routes, schema/migrations, actual test commands/results, and separately unverified browser, IFC or export capabilities. No live production invoice/model is necessary for test fixtures.

## Primary source references

- [Autodesk: Revit positioning](https://help.autodesk.com/cloudhelp/2027/ENU/Revit-Model/files/GUID-9DD9DCDB-F80F-4FCE-BA87-FE49B66936CF.htm), [survey point and project base point](https://help.autodesk.com/cloudhelp/2027/ENU/Revit-Model/files/GUID-68611F67-ED48-4659-9C3B-59C5024CE5F2.htm), [loadable-family workflow](https://help.autodesk.com/cloudhelp/2027/ENU/Revit-Customize/files/GUID-73E197AA-AA57-49B9-8CE5-1056C7BF8B7E.htm).
- [Graphisoft: Origins](https://help.graphisoft.com/AC/30/INT/Topics/030_Interaction/030_Interaction-19.html), [Survey Point](https://help.graphisoft.com/AC/30/INT/Topics/020_Configuration/020_Configuration-37.html), [Favorites](https://help.graphisoft.com/AC/30/INT/Topics/020_Configuration/020_Configuration-56.html), [Complex Profiles](https://help.graphisoft.com/AC/30/INT/Topics/040_ElementsVB/040_ElementsVB-55.html), [Composites](https://help.graphisoft.com/AC/30/INT/Topics/025_Attributes/025_Attributes-28.html).
- [buildingSMART: IfcMapConversion](https://standards.buildingsmart.org/IFC/RELEASE/IFC4_3/HTML/lexical/IfcMapConversion.htm), [IfcProjectedCRS](https://standards.buildingsmart.org/IFC/RELEASE/IFC4_3/HTML/lexical/IfcProjectedCRS.htm), [wall quantity semantics](https://standards.buildingsmart.org/IFC/RELEASE/IFC4_3/HTML/lexical/Qto_WallBaseQuantities.htm), [public IFC certification data](https://github.com/buildingSMART/Certification-datasets). IFC4.3 documentation as reference is not a claim the current parser supports IFC4.3.
