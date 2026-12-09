# Jointwork | Archicad-Style Expandable Web BIM Workspace

**Implementation brief for Google AI Studio.** Apply this to the existing Jointwork app, not a new website. The compact BIM page is a 3D viewer; pressing its maximize control opens an in-app Archicad-style workbench. The goal is familiarity in layout, tool placement, information density and editing behavior, not the Archicad brand. Use original Jointwork icons, labels, typography and assets. Use the companion `Jointwork-BIM-Element-Library-and-Survey-Coordinates.md` for element schemas, type libraries and coordinates; this file owns presentation, interaction and viewport lifecycle.

## 1. Inspect and preserve the current app

1. Inspect the current BIM route, viewport scene ownership, model/version selection, viewer engine, navigation, permission checks, and Persian labels. In the earlier Next.js snapshot the BIM page was under `/projects/[id]/bim`; discover the live route rather than assuming the snapshot is current.
2. Keep project context, model IDs, IFC version comparison, takeoffs, approvals, persistence and existing permissions. Leave other Jointwork pages untouched. Reuse the existing scene, parser and components where they work. Do not make a second 3D renderer or load the same IFC again to change layout.
3. Build a **working, integrated interface**, not screenshots or a visual shell with inert buttons. A capability unavailable in the existing project must be hidden or clearly disabled with an honest reason. Never report that a model was edited, converted, or saved when only a mock action ran.
4. Implement only original Jointwork UI assets. A similar workflow does not require bundled Archicad libraries, copied branded artwork, or emulation of proprietary file formats.

## 2. Two modes, one viewport

| State | What the user sees | What clicking does |
|---|---|---|
| **Compact (default on initial visit)** | Image area is the live 3D viewport only; no BIM toolbox, ribbon, editable Info Box, inspector, Navigator or project tabs within it. Only the overlay expand control, necessary loading/error feedback, and ordinary canvas navigation. Do not erase the parent project's existing website header/navigation. | Orbit, pan and zoom work locally. No authoring tools. Top-right canvas overlay button: «بزرگ‌نمایی میزکار BIM»; it expands the workspace, not the camera zoom. |
| **Expanded workbench** | App-level full-viewport workspace with replacement compact BIM chrome and the same 3D scene. Menu/toolbar/Info Box above, Toolbox on the physical left, canvas center, Navigator and optional settings on the physical right, and quick options/status below. | Show context-aware modeling, view, library, coordinates, and selection actions. The reverse action is «بازگشت به نمایش کوچک». |
| **Optional browser fullscreen** | Same expanded workbench, with browser UI hidden only through a separate explicit user action. | «تمام‌صفحهٔ مرورگر». If unsupported/denied, silently retain in-app expansion and show a short explanatory notice; this is not required for the normal maximize flow. |

- Expand in one click without navigating away or resetting the browser scroll. CSS layout plus a viewport resize is sufficient. Preserve selection, current project/model/version, camera target/projection, layer visibility, section/clipping, rendering settings, tool-independent preferences and saved view. Use one renderer/canvas lifecycle when possible; with portals, do not remount the canvas subtree accidentally. Use ResizeObserver and coalesce renderer resize to animation frames.
- On entering expanded mode, save prior page scroll and focus, move focus to the workbench heading or first enabled control, and prevent hidden background chrome from receiving focus. On collapse restore page scroll and focus to «بزرگ‌نمایی میزکار BIM». Do not trigger a document write on expand/collapse.
- Escape priority: close a non-blocking open popup → cancel currently uncommitted sketch/placement or active preview → clear selection or restore temporary selection as defined by tool → exit expanded mode when idle. If a dirty settings dialog is active, show its discard/apply/cancel workflow first. Do not bind browser/system shortcuts or hijack text inputs.
- Default to Compact after a fresh visit; do not persist expanded as the global default. Preserve panel widths/visibility when re-expanding by user preference, without changing project data.
- For 3D input, distinguish click, drag, double-click and right-click from camera gestures. A navigation drag must never create geometry. Prefer the viewer's existing mouse bindings; provide equivalents and visible help for browser users.

## 3. Expanded layout and visual direction

Use an Archicad-like **desktop work surface**, not a marketing dashboard: dense toolbars, grouped icons, subtle separators, neutral light chrome, compact field heights, a legible status bar, and most pixels reserved for the canvas. No oversized cards, ornamental backgrounds, or empty dashboards. Use an original Jointwork selection blue and previews with a distinguishable shape/outline in addition to color. Keep a readable Persian application face, with short English command names in tooltips where helpful.

```text
┌──────────────── File/Edit/View/Design/Document/Options/Window/Help ── exit ┐
├──────────────── command strip: undo, redo, fit, snap, measure, etc. ───────┤
├──────────────────── Info Box: active tool or selected elements ───────────┤
│ Toolbox │ Floor Plan / 3D / Section … view tabs          │ Navigator      │
│ Select  │                                               │ Project Map    │
│ Design  │                    BIM CANVAS                 │ View Map       │
│ Doc     │        handles, axis, context Pet Palette      │ Layout Book    │
│ Coord   │              and near-cursor Tracker           │ Publisher Sets │
│         │                                               │ Settings drawer│
├──────────────── quick options • status • units • X / Y / Z • zoom ────────┤
```

- Keep toolbox physically left and Navigator physically right for this default profile even in Persian; RTL applies to text, menu/item content and forms, not to the CAD axes, mouse navigation, toolbar action order, or the layout above. Show dimensions, GUIDs, decimal coordinates and mixed engineering text with explicit direction isolation. Add only a deliberate optional mirrored profile later, not automatic inversion.
- Desktop: left rail roughly 56–72 px, with expandable labeled tool groups; right dock roughly 280–340 px, collapsible/resizable; Info Box single-line with overflow menu; bottom bar compact. These are design targets, not hard minimums; keep the canvas dominant. On narrower screens, place both sides in drawers rather than squeezing the canvas. Touch users get buttons for fit/orbit/selection modes, long-press or a kebab for contextual actions, and bottom sheets for settings; no hover-only actions. Do not force mobile desktop-density.
- Persistent preferences: dock widths, collapse flags, last expanded navigator tab, and tool favorites per user/device. Shared project data (models, saved views, project coordinate transforms and permissions) must not be stored only in localStorage.
- Follow keyboard focus order, contrast, live status announcements, keyboard-openable menus and Escape dismissal. A tooltip includes function and optional shortcut. Icon-only controls have accessible Persian labels. Avoid duplicating hidden panels in the accessibility tree.

## 4. Areas and click-level behavior

| Area / control | Initial click or gesture | Result / constraint |
|---|---|---|
| Menu Bar → «فایل» | Opens only implemented model/file commands. | Upload/import, version review and authorized IFC export open their existing dialogs. Escape closes menu; open/save web documents via product flows, not fake OS actions. |
| Menu Bar → «ویرایش» | Shows Undo, Redo, Move, Rotate, Duplicate, Delete where available. | Display command scope before write; menu item and shortcut share one command. Undo/Redo only permitted for the applicable edit stack and revision. |
| Menu Bar → «نما» | Shows 3D, plan/section where actually supported, fit, projection and visibility controls. | Actions modify camera/presentation or open a real saved view; no geometry edit. |
| Menu Bar → «طراحی» | Shows supported model-element tools and settings. | Selecting Wall/Beam/Column/Slab activates tool; it must not write immediately. |
| Menu Bar → «مستندات» | Lists supported dimensions, labels, saved views, schedules and layout commands. | A real view annotation is a view-owned record, not a model element; hide unimplemented operations instead of drawing fake dialogs. |
| Menu Bar → «تنظیمات / پنجره / راهنما» | Coordinates, units, panels, shortcuts and supported help. | Unit formatter change never moves/scales geometry. Toggle panels without losing canvas state. |
| Quick Toolbar: «نمایش کل» | Fit current visible model. | Sets camera target/extent without modifying model. |
| Quick Toolbar: «برازش انتخاب» | Fit visible selected elements. | Disabled if there is no suitable selection; no project write. |
| Quick Toolbar: «جداسازی» / «بازنشانی پنهان‌سازی» | Temporarily isolates or restores visibility. | Never delete elements. Mark isolation prominently. Clear only isolation on reset. |
| Quick Toolbar: «اندازه‌گیری» | Activate a two-point measurement overlay. | Snap to supported points; display units and coordinate reference. Escape exits. Measuring is read-only. |
| Toolbox → «انتخاب» | Sets selection tool. | Click selects one, modifier toggles; box gesture uses window/crossing behavior only when implemented and documented. Clicking empty canvas clears; Nav drag does not clear. |
| Toolbox → «دیوار / تیر / ستون / دال» | Activates corresponding draw tool and its Info Box. | Type/Favorite and geometry method remain editable before placement. Show required plane/story. In non-authoring role or reference IFC, preview only if supported; no native edit masquerade. |
| Info Box → «نوع / تیپ» | Opens searchable type chooser with preview, source and pinned version. | With no selection, sets placement default. With compatible editable selection, show exact instance count and confirm replacement. Mixed selection shows «چند مقدار»; no blind bulk writes. |
| Info Box → «روش ترسیم» | Dropdown of supported geometry methods. | For wall: straight/chain; slab: polygon/rectangle. Never render a mode as enabled unless its draw logic exists. |
| Info Box → «طبقه / تراز / آفست / لایه» | Human-readable field, numeric input, or bound selector. | Show defaults, validation and permitted scope. Changing selected element fields submits an authorized model change, changing default fields does not. |
| Info Box → «تنظیمات ابزار» | Opens full Tool Settings sheets. | Geometry, story/elevation, construction/type, display/classification and ID fields only when supported. Apply/Cancel clearly distinct; draft edits may preview but must not save before Apply. |
| Navigator → «نقشهٔ پروژه» | Shows viewpoints grouped by storey and view kind. | Open a real plan, section, elevation, or 3D view. When 3D is only available, show only 3D plus honest placeholders if helpful. Selecting a story filter is not a floor-plan editor. |
| Navigator → «نقشهٔ نماها» | Shows saved presentations. | Opening restores saved projection/filter/camera where supported. Creating a saved view is distinct from merely opening an existing view. |
| Navigator → «دفتر شیت‌ها / انتشار» | Shows real layouts/sets only if functionality exists. | Layout/page and publishing queue are separate concepts. Do not imply sheet authoring is implemented by displaying an empty Tab. |
| View tabs | Switches between opened views. | Persist per-view camera/selection policy and display settings; closing a view tab never deletes an underlying saved view. |
| Canvas pointer over vertex/edge/face | Shows prehighlight and eligible snap with cursor marker. | Clicking selected geometry opens contextual Pet Palette when appropriate. Position palette near cursor then clamp inside canvas; no offscreen menu. |
| Pet Palette → «جابجایی / چرخش / تغییر طول / آفست / درج رأس» | Opens only actions valid for target element, selection, geometry handle and role. | Enters preview first, then explicit commit through click/Enter. Escape rolls back preview. Edge versus vertex must expose different applicable actions. |
| Tracker | Appears while drawing/moving when snap or numeric input is active. | Tab to cycle X/Y/Z/distance/angle fields, Enter commits valid step, Escape cancels. Parse Persian digits/decimal separators consistently; display source units. |
| Status / Quick Options | Displays active tool, next action, snap, projection, view scale where relevant, active plane/storey and X/Y/Z. | Each editable toggle shows later state and scope. For survey coordinates show local/shared mode; changing display mode does not move geometry. |
| «نقطهٔ مبنا / نقشه‌برداری» | Opens coordinate panel and pick-on-model tool. | Preview reference, sign/axis and transform; scene selection confirms point only, and saving project survey transform is a separate authorized action. |
| «مقایسهٔ نسخه‌ها / متره» | Opens the existing version comparison or quantity pane within the workbench. | Keep the camera and selection; reveal exact old/new versions and provenance. Do not silently replace current view or promote quantities. |
| «بستن میزکار» | Collapses workspace. | If there is an uncommitted draft, ask Apply/Discard/Stay as appropriate; do not lose committed geometry/selection or duplicate changes. |

## 5. Interaction contracts for core modeling

- **Wall:** choose type, story and reference line → snap first point → preview body and dimensions → choose endpoint or enter length/angle → validate length, permitted layer and level → commit a model operation → show selection/undo. Chain mode starts next segment from last accepted endpoint using explicit tool state.
- **Beam/Column:** beam requires start/end plus section and elevations; column requires insertion point plus profile and base/top conditions. Show actual geometry previews, not generic fixed cuboids when the selected profile has defined geometry. If only a basic shape is supported, state that limitation.
- **Slab:** set thickness and story → enter polygon/rectangle → preview closed contour → reject open/self-intersecting/degenerate contour → explicit commit. Imported reference IFCs are not native edit targets until modeled in an explicitly supported authoring layer.
- **Modifiers:** Keep camera, selection and editing modes mutually predictable. Snap toggles do not change model coordinates; locked layers prevent commit, not inspection.
- **Error flow:** On preview-only failure, highlight offending input and preserve valid parts of draft. On save conflict, preserve draft as recoverable and show Retry/Reload/Resolve; never overwrite an unseen newer revision. No success toast before persistence confirmation.
- **Undo scopes:** Undo an authoring transaction rather than each pointer update. Navigation/camera must not consume model Undo. Server validates role, project access, type version and geometry on writes; never trust disabled UI as the permission boundary.

## 6. States and performance

Maintain separate stores for canvas/scene, view-local state, command/tool session, project data, and UI chrome. A single command registry owns command IDs, title, shortcut, `isVisible(context)`, `isEnabled(context)`, disabled reason, actions, and undo label. Use states such as `idle → selecting → drawing/preview → validating → committing → committed/error`; opening a panel is not a domain mutation. Keep viewer parsing/costly geometry work off the main interaction path where practical; show real progress or an indeterminate loading state with cancellation. WebGL initialization failure must leave BIM version and metadata accessible with a visible fallback. Use reduced-motion preferences and resize the renderer without duplicate GPU contexts.

Focus the canvas before activating canvas shortcuts. Support a discoverable shortcut sheet. Common interactions: Escape to cancel, Enter to confirm, Tab through Tracker fields when it owns focus, and Undo/Redo only when the workspace owns focus and the browser action is not required. Do not swallow keystrokes in dialogs, search fields, or text editors. Preserve right-click behavior outside the canvas.

For user permission/locking, communicate read-only vs editable. Model previews, imported references, quantities and render proxies must be distinguishable. In project compare mode, keep prior/current version identities visible and never silently promote an imported proxy to valid estimating data.

## 7. Implementation sequence and checks

1. **Shell:** compact viewer, expand/collapse, same scene state, layout and accessibility. Validate reload and repeated toggles with a non-empty model.
2. **Working controls:** bind effective navigation, selection, visibility, properties, real navigator views and command registry. Prove every enabled command has an action and disabled ones carry reasons.
3. **Authoring capabilities:** integrate element library and survey coordinate brief. Start with genuine operations supported by the project, show their persistence/undo, and gate the rest.
4. **Verification:** run existing build/type/unit checks and record commit plus results. Then run browser cases at desktop (1440×900, 1024×768) and a small touch viewport. Use a real IFC fixture plus a synthetic project with edit and view-only roles. Report exactly which backend/browser capabilities were verified rather than showing static layout screenshots as proof.

### Acceptance checklist

- Initial visit visibly shows only the embedded viewer, not the modeling chrome; one click expands inside the web app without a new window or route-stack glitch.
- Select an element, orbit, isolate a layer, and clip a model in compact/expanded as supported; expand/collapse twice. Model ID, version ID, camera, selection and section state are unchanged; no second IFC request or persistent WebGL resource growth attributable to the toggle.
- In expanded desktop layout the physical toolbox/canvas/Navigator positions match the sketch. Persian labels do not reverse coordinates or overlap. Toolbars fit, dock resizes, keyboard menu reachability and restored focus pass.
- Select Wall, change a default with nothing selected, inspect an existing wall, then switch to Slab. Defaults and instance edits are distinct. Cancel an invalid polygon; no record is created. Commit a valid editable element, refresh and find its stable ID; Undo behavior is verified.
- Right-click eligible edge vs vertex; palette contents differ. Numeric tracker values are validated and test with Persian digits. Escape cancels the current interaction before collapse.
- Read-only role can inspect, fit and navigate but cannot mutate the project through a command, keyboard or HTTP request. Imported/unsupported functions are not presented as editable.
- Set survey reference with the companion test: show local/shared point coordinates and confirm geometry did not move; report old/new coordinate revision separately.
- Test unsupported browser fullscreen, WebGL fallback, small-screen drawers, model loading, and unsaved changes. A failed save never shows success; returning to the main web page restores its ordinary controls.

## Official interaction references

- Graphisoft Archicad 30: [Main palettes and placement](https://help.graphisoft.com/AC/30/INT/Topics/020_Configuration/020_Configuration-16.html), [Toolbox](https://help.graphisoft.com/AC/30/INT/Topics/020_Configuration/020_Configuration-21.html), [Info Box](https://help.graphisoft.com/AC/30/INT/Topics/140_UserInterfaceDialogBoxes/140_UserInterfaceDialogBoxes-21.html).
- Graphisoft Archicad 30: [Navigator and view maps](https://help.graphisoft.com/AC/30/INT/Topics/030_Interaction/030_Interaction-2.html), [Pet Palette settings](https://help.graphisoft.com/AC/30/INT/Topics/140_UserInterfaceDialogBoxes/140_UserInterfaceDialogBoxes-6.html), [Tracker](https://help.graphisoft.com/AC/30/INT/Topics/030_Interaction/030_Interaction-40.html), [Survey Point](https://help.graphisoft.com/AC/30/INT/Topics/020_Configuration/020_Configuration-37.html).
