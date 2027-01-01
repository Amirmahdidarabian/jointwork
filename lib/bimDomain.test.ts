import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createDefaultCoordinateSystem,
  displayUnitToMeters,
  extractIfcGeoreference,
  forwardTransformPoint,
  internalToFrame,
  inverseTransformPoint,
  metersToDisplayUnit,
  parseStrictNumericInput,
  solveTwoPointSurveyAlignment,
} from './bimCoordinates';
import {
  buildSanitizedFavorite,
  canDeleteElementType,
  countAffectedTrackingInstances,
  createDefaultBimLibrary,
  isLayerLockedForElement,
  publishTypeAndSyncInstances,
  validateAndComputeBeam,
  validateAndComputeColumn,
  validateAndComputeSlab,
  validateAndComputeWall,
} from './bimLibrary';
import { parseBimSourceFile } from './bim';
import {
  buildCategoryTakeoffSummary,
  formatScheduleHeaderWithUnit,
  getQuantityUnitInfo,
  parseCsvMatrix,
  parseSheetsManifestJson,
  REVIT_NO_QUANTITIES_WARNING,
} from './ifcSemantics';
import { buildMinimalXlsxBuffer, readXlsxFirstSheetRows } from './xlsxReader';
import { parseIfcBufferWithWebIfc } from './webIfcClient';
import {
  computeMiteredWallGeometries,
  createRectangularWallsFromCorners,
  createWallOrBeamFromPoints,
  DEFAULT_CONSTRUCTION_COMPOSITES,
} from './bimCad';
import type { BimElementQuantity } from './types';

describe('BIM Survey & Coordinate Reference Systems (4 Frames)', () => {
  it('computes exact spec fixture a=(10,20,2), q=(500000,4000000,120), θ=+90°, p=(13,24,3) -> (499996,4000003,121) and round-trips inverse < 1mm', () => {
    const cs = createDefaultCoordinateSystem('prj_test');
    cs.surveyControl = {
      ...cs.surveyControl,
      configured: true,
      internalAnchor: [10, 20, 2],
      targetSurvey: [500000, 4000000, 120],
      rotationDeg: 90,
      scale: 1,
      horizontalCrs: 'EPSG:32639',
      verticalDatum: 'EGM96',
      verticalStatus: 'known',
    };

    const pInternal: [number, number, number] = [13, 24, 3];
    const pSurvey = internalToFrame(pInternal, 'survey', cs);

    assert.ok(Math.abs(pSurvey[0] - 499996) < 1e-6, `Expected E=499996, got ${pSurvey[0]}`);
    assert.ok(Math.abs(pSurvey[1] - 4000003) < 1e-6, `Expected N=4000003, got ${pSurvey[1]}`);
    assert.ok(Math.abs(pSurvey[2] - 121) < 1e-6, `Expected Z=121, got ${pSurvey[2]}`);

    const roundTrip = inverseTransformPoint(pSurvey, {
      internalAnchor: [10, 20, 2],
      targetOrigin: [500000, 4000000, 120],
      rotationDeg: 90,
      scale: 1,
    });
    assert.ok(Math.abs(roundTrip[0] - pInternal[0]) < 1e-3);
    assert.ok(Math.abs(roundTrip[1] - pInternal[1]) < 1e-3);
    assert.ok(Math.abs(roundTrip[2] - pInternal[2]) < 1e-3);
  });

  it('keeps Project Zero isolated from Survey Reference Point', () => {
    const cs = createDefaultCoordinateSystem('prj_test');
    cs.projectOrigin = {
      ...cs.projectOrigin,
      internalAnchor: [5, 5, 0],
      rotationDeg: 0,
    };
    cs.surveyControl = {
      ...cs.surveyControl,
      configured: true,
      internalAnchor: [10, 20, 2],
      targetSurvey: [500000, 4000000, 120],
      rotationDeg: 90,
      scale: 1,
    };

    const p: [number, number, number] = [13, 24, 3];
    const projCoord = internalToFrame(p, 'project', cs);
    const surveyCoord = internalToFrame(p, 'survey', cs);

    assert.equal(projCoord[0], 8);
    assert.equal(projCoord[1], 19);
    assert.equal(projCoord[2], 3);

    assert.ok(Math.abs(surveyCoord[0] - 499996) < 1e-6);
    assert.ok(Math.abs(surveyCoord[1] - 4000003) < 1e-6);
    assert.ok(Math.abs(surveyCoord[2] - 121) < 1e-6);

    const directForward = forwardTransformPoint(p, {
      internalAnchor: [10, 20, 2],
      targetOrigin: [500000, 4000000, 120],
      rotationDeg: 90,
      scale: 1,
    });
    assert.deepEqual(directForward, surveyCoord);
  });

  it('solves 2-point survey alignment cleanly and rejects excessive residual', () => {
    const good = solveTwoPointSurveyAlignment({
      a1: [10, 20, 2],
      q1: [500000, 4000000, 120],
      a2: [10, 30, 2],
      q2: [499990, 4000000, 120],
      scale: 1.0,
      toleranceMeters: 0.05,
    });
    assert.equal(good.valid, true);
    assert.ok(Math.abs(good.rotationDeg - 90) < 1e-4);
    assert.ok(good.horizontalResidualM < 0.001);

    const badResidual = solveTwoPointSurveyAlignment({
      a1: [0, 0, 0],
      q1: [500000, 4000000, 0],
      a2: [10, 0, 0],
      q2: [500015, 4000000, 0],
      scale: 1.0,
      toleranceMeters: 0.05,
    });
    assert.equal(badResidual.valid, false);
    assert.ok(badResidual.horizontalResidualM > 4.9);
  });

  it('parses Persian and Arabic digits strictly and rejects malformed numbers', () => {
    const fa = parseStrictNumericInput('۱۲۳.۴۵');
    assert.equal(fa.ok, true);
    assert.equal(fa.value, 123.45);

    const ar = parseStrictNumericInput('−٥٠٠٠٠٠٫٢٥');
    assert.equal(ar.ok, true);
    assert.equal(ar.value, -500000.25);

    const invalid = parseStrictNumericInput('12abc');
    assert.equal(invalid.ok, false);
  });

  it('converts display units m / mm / ft at UI boundary accurately', () => {
    assert.equal(metersToDisplayUnit(2.5, 'mm'), 2500);
    assert.equal(displayUnitToMeters(2500, 'mm'), 2.5);
    assert.ok(Math.abs(displayUnitToMeters(metersToDisplayUnit(3.048, 'ft'), 'ft') - 3.048) < 1e-6);
  });

  it('detects absent vs present IFC georeference honestly', () => {
    const noGeo = extractIfcGeoreference("ISO-10303-21;\nFILE_SCHEMA(('IFC4'));\n#1=IFCWALL(...);");
    assert.equal(noGeo.status, 'unspecified');

    const withGeo = extractIfcGeoreference(
      "ISO-10303-21;\n#10=IFCPROJECTEDCRS('EPSG:32639','WGS 84 / UTM zone 39N','WGS84','EGM96',$,$,$);\n#11=IFCMAPCONVERSION(#1,#10,500000.,4000000.,120.,0.,1.,1.);"
    );
    assert.equal(withGeo.status, 'georeferenced');
    assert.equal(withGeo.crsName, 'EPSG:32639');
    assert.equal(withGeo.eastings, 500000);
    assert.equal(withGeo.northings, 4000000);
  });
});

describe('BIM Element Library Lifecycle, Propagation, Favorites & Layer Locks', () => {
  const sampleElements: BimElementQuantity[] = [
    {
      globalId: 'W_FOLLOW',
      expressId: 101,
      name: 'دیوار پیرو تیپ',
      ifcType: 'IfcWall',
      storey: 'طبقه همکف',
      material: 'آجر',
      quantityType: 'area',
      originalUnit: 'm2',
      normalizedUnit: 'مترمربع',
      value: 12,
      source: 'geometry_derived',
      position: [0, 1.5, 0],
      dimensions: [4, 3, 0.3],
      typeId: 'type_wall_ext30',
      typeRevision: 1,
      typeRevisionPolicy: 'follow_type',
      layerId: 'lyr_wall_ext',
      layerName: 'معماری - دیوار خارجی',
    },
    {
      globalId: 'W_PINNED',
      expressId: 102,
      name: 'دیوار قفل‌شده روی نسخه ۱',
      ifcType: 'IfcWall',
      storey: 'طبقه همکف',
      material: 'آجر',
      quantityType: 'area',
      originalUnit: 'm2',
      normalizedUnit: 'مترمربع',
      value: 12,
      source: 'geometry_derived',
      position: [5, 1.5, 0],
      dimensions: [4, 3, 0.3],
      typeId: 'type_wall_ext30',
      typeRevision: 1,
      typeRevisionPolicy: 'pinned',
      layerId: 'lyr_wall_ext',
      layerName: 'معماری - دیوار خارجی',
    },
  ];

  it('publishes type revision to follow_type instances only and skips pinned instances', () => {
    const lib = createDefaultBimLibrary('prj_test');
    const wallType = lib.types.find((t) => t.id === 'type_wall_ext30')!;
    const draftedType = {
      ...wallType,
      draftPatch: { thicknessM: 0.35, heightM: 3.2 },
    };

    const counts = countAffectedTrackingInstances(sampleElements, draftedType.id);
    assert.equal(counts.totalLinked, 2);
    assert.equal(counts.trackingCount, 1);
    assert.equal(counts.pinnedCount, 1);

    const { publishedType, updatedElements, updatedCount, pinnedSkippedCount } =
      publishTypeAndSyncInstances(draftedType, sampleElements, 'usr_pm', '2026-12-08T10:00:00.000Z');

    assert.equal(publishedType.revision, 2);
    assert.equal(publishedType.status, 'published');
    assert.equal(updatedCount, 1);
    assert.equal(pinnedSkippedCount, 1);

    const followAfter = updatedElements.find((e) => e.globalId === 'W_FOLLOW')!;
    const pinnedAfter = updatedElements.find((e) => e.globalId === 'W_PINNED')!;
    assert.equal(followAfter.dimensions[2], 0.35);
    assert.equal(followAfter.dimensions[1], 3.2);
    assert.equal(followAfter.typeRevision, 2);
    assert.equal(pinnedAfter.dimensions[2], 0.3);
    assert.equal(pinnedAfter.typeRevision, 1);
  });

  it('blocks deletion of referenced types and sanitizes favorites (no instance IDs or coords)', () => {
    const lib = createDefaultBimLibrary('prj_test');
    const wallType = lib.types.find((t) => t.id === 'type_wall_ext30')!;

    const check = canDeleteElementType('type_wall_ext30', sampleElements);
    assert.equal(check.allowed, false);
    assert.equal(check.referencingCount, 2);

    const fav = buildSanitizedFavorite({
      projectId: 'prj_test',
      ownerId: 'usr_pm',
      name: 'دیوار نما آماده',
      typeDef: wallType,
      baseOffsetM: 0.1,
    });
    assert.equal('globalId' in fav, false);
    assert.equal('position' in fav, false);
    assert.equal(fav.typeId, 'type_wall_ext30');
  });

  it('enforces layer lock check for elements on locked layers', () => {
    const lib = createDefaultBimLibrary('prj_test');
    const lockedLayers = lib.layers.map((l) =>
      l.id === 'lyr_wall_ext' ? { ...l, locked: true } : l
    );
    const lockRes = isLayerLockedForElement(sampleElements[0], lockedLayers);
    assert.equal(lockRes.locked, true);
  });

  it('validates analytical geometry for wall, beam, column, and slab with holes', () => {
    const wallOk = validateAndComputeWall({
      start: [0, 0],
      end: [5, 0],
      thicknessM: 0.25,
      heightM: 3,
      openingAreaM2: 2,
    });
    assert.equal(wallOk.valid, true);
    assert.equal(wallOk.netAreaM2, 13);

    const wallBad = validateAndComputeWall({
      start: [0, 0],
      end: [0, 0],
      thicknessM: 0.2,
      heightM: 3,
    });
    assert.equal(wallBad.valid, false);

    const beamOk = validateAndComputeBeam({
      start: [0, 0],
      end: [6, 0],
      widthM: 0.3,
      depthM: 0.5,
    });
    assert.equal(beamOk.valid, true);
    assert.equal(beamOk.netVolumeM3, 0.9);

    const colOk = validateAndComputeColumn({
      shape: 'rectangle',
      heightM: 3.2,
      widthM: 0.4,
      depthM: 0.4,
    });
    assert.equal(colOk.valid, true);

    const slabOk = validateAndComputeSlab({
      outerRing: [
        [0, 0],
        [10, 0],
        [10, 5],
        [0, 5],
      ],
      holes: [
        [
          [2, 2],
          [4, 2],
          [4, 4],
          [2, 4],
        ],
      ],
      thicknessM: 0.2,
    });
    assert.equal(slabOk.valid, true);
    assert.equal(slabOk.netAreaM2, 46);
    assert.equal(slabOk.netVolumeM3, 9.2);
  });
});

describe('Honest IFC Validation & Native Format Rejection', () => {
  it('rejects native .rvt and .pln files with Persian guidance and zero fabricated elements', () => {
    const rvt = parseBimSourceFile('tower.rvt', Buffer.from('fake revit binary'));
    assert.ok(Boolean(rvt.error));
    assert.equal(rvt.elements.length, 0);
    assert.ok(rvt.error?.includes('از نرم‌افزار مبدا خروجی IFC بگیرید'));
    assert.equal(rvt.validationReport.status, 'invalid_or_unsupported');

    const pln = parseBimSourceFile('villa.pln', Buffer.from('fake archicad binary'));
    assert.ok(Boolean(pln.error));
    assert.equal(pln.elements.length, 0);
    assert.ok(pln.error?.includes('از نرم‌افزار مبدا خروجی IFC بگیرید'));
  });

  it('parses IFC4 STEP with SHA-256, duplicate GUID detection, Qto provenance, and georeference', () => {
    const sampleIfc = [
      'ISO-10303-21;',
      'HEADER;',
      "FILE_SCHEMA(('IFC4'));",
      'ENDSEC;',
      'DATA;',
      '#1=IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.);',
      "#10=IFCWALL('2O2Fr$t4X7Zf8NOew3FNr1',#2,'دیوار شمالی',$,$,#3,#4,$);",
      "#11=IFCWALL('2O2Fr$t4X7Zf8NOew3FNr1',#2,'دیوار تکراری',$,$,#3,#4,$);",
      "#12=IFCQUANTITYAREA('NetSideArea',$,$,18.5,$);",
      'ENDSEC;',
      'END-ISO-10303-21;',
    ].join('\n');

    const res = parseBimSourceFile('sample.ifc', Buffer.from(sampleIfc, 'utf8'));
    assert.equal(res.error, undefined);
    assert.equal(res.schemaVersion, 'IFC4');
    assert.equal(res.validationReport.checksumSha256.length, 64);
    assert.equal(res.validationReport.duplicateGuids.length, 1);
    assert.equal(res.validationReport.status, 'partially_readable');
    assert.equal(res.validationReport.georeferenceStatus, 'unspecified');
  });
});

describe('Mitered Wall Corners & Composite Layer Continuity (L-Junction & T-Junction)', () => {
  it('keeps wall identities distinct when a rectangle is drawn in a single clock tick', (t) => {
    t.mock.method(Date, 'now', () => 1712345678901);
    t.mock.method(Math, 'random', () => 0.5);
    const walls = createRectangularWallsFromCorners([0, 0], [6, 4], {
      namePrefix: 'دیوار', storey: 'همکف', storeyBaseY: 0,
      height: 3, thickness: 0.3, referenceLine: 'outer',
    });
    assert.equal(new Set(walls.map(wall => wall.globalId)).size, 4);
  });

  it('produces exact 45-degree mitered outer, inner, and composite band vertices for a 4-wall rectangle with zero notches or overlaps', () => {
    const walls = createRectangularWallsFromCorners([0, 0], [6, 4], {
      namePrefix: 'دیوار پیرامونی',
      storey: 'طبقه همکف',
      storeyBaseY: 0,
      height: 3.0,
      thickness: 0.3,
      referenceLine: 'outer',
      compositeId: 'EXT_W30',
    });
    assert.equal(walls.length, 4);

    const miterMap = computeMiteredWallGeometries(walls, DEFAULT_CONSTRUCTION_COMPOSITES);
    assert.equal(miterMap.size, 4);

    const extComp = DEFAULT_CONSTRUCTION_COMPOSITES.find((c) => c.id === 'EXT_W30')!;
    const [north, east, south, west] = walls.map((w) => miterMap.get(w.globalId)!);
    for (const g of [north, east, south, west]) {
      assert.equal(g.startJoined, true);
      assert.equal(g.endJoined, true);
      assert.equal(g.bands.length, extComp.layers.length);
    }

    // With referenceLine='outer' on [0,0]..[6,4], outer faces lie exactly on x=0, x=6, z=0, z=4
    const near = (a: [number, number], b: [number, number]) =>
      Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-3;

    // North end outer corner == East start outer corner == (6, 0)
    assert.ok(near(north.outerQuad[1], [6, 0]), `Expected NE outer (6,0), got ${north.outerQuad[1]}`);
    assert.ok(near(east.outerQuad[0], [6, 0]), `Expected East start outer (6,0), got ${east.outerQuad[0]}`);
    // North end inner corner == East start inner corner == (5.7, 0.3)
    assert.ok(near(north.outerQuad[2], [5.7, 0.3]), `Expected NE inner (5.7,0.3), got ${north.outerQuad[2]}`);
    assert.ok(near(east.outerQuad[3], [5.7, 0.3]), `Expected East start inner (5.7,0.3), got ${east.outerQuad[3]}`);

    // All 4 composite bands meet seamlessly at every corner between consecutive walls
    const loop = [north, east, south, west];
    for (let i = 0; i < 4; i++) {
      const curr = loop[i];
      const next = loop[(i + 1) % 4];
      for (let b = 0; b < curr.bands.length; b++) {
        assert.ok(
          near(curr.bands[b].quad[1], next.bands[b].quad[0]),
          `Band ${b} outer edge mismatch at corner ${i}`
        );
        assert.ok(
          near(curr.bands[b].quad[2], next.bands[b].quad[3]),
          `Band ${b} inner edge mismatch at corner ${i}`
        );
      }
    }
  });

  it('trims interior partition wall flush against host wall face at T-junction without poke-through', () => {
    const hostWall = createWallOrBeamFromPoints([0, 0], [6, 0], {
      ifcType: 'IfcWall',
      name: 'دیوار اصلی',
      storey: 'طبقه همکف',
      storeyBaseY: 0,
      height: 3.0,
      thickness: 0.3,
      referenceLine: 'center',
      compositeId: 'EXT_W30',
    })!;
    const partition = createWallOrBeamFromPoints([3, 0], [3, 4], {
      ifcType: 'IfcWall',
      name: 'دیوار جداکننده',
      storey: 'طبقه همکف',
      storeyBaseY: 0,
      height: 3.0,
      thickness: 0.15,
      referenceLine: 'center',
      compositeId: 'INT_W15',
    })!;

    const miterMap = computeMiteredWallGeometries([hostWall, partition], DEFAULT_CONSTRUCTION_COMPOSITES);
    const partGeom = miterMap.get(partition.globalId)!;
    assert.equal(partGeom.startJoined, true);
    assert.equal(partGeom.endJoined, false);
    // Start edge of partition should trim flush to host wall's +Z face (z = +0.15)
    assert.ok(Math.abs(partGeom.outerQuad[0][1] - 0.15) < 1e-3);
    assert.ok(Math.abs(partGeom.outerQuad[3][1] - 0.15) < 1e-3);
  });
});

describe('Revit IFC4 Relational Quantities, Common PSets, Schedules & Sheets Manifest', () => {
  const revitIfc4Fixture = [
    'ISO-10303-21;',
    'HEADER;',
    "FILE_DESCRIPTION(('ViewDefinition [ReferenceView_V1.2]'),'2;1');",
    "FILE_NAME('revit-export.ifc','2027-01-01T10:00:00',('Architect'),('Studio'),'IFC4 Exporter','Autodesk Revit 2025','');",
    "FILE_SCHEMA(('IFC4'));",
    'ENDSEC;',
    'DATA;',
    '#1=IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.);',
    '#2=IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.);',
    '#3=IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.);',
    '#4=IFCUNITASSIGNMENT((#1,#2,#3));',
    "#5=IFCPROJECT('PRJ_GUID_001',$,'Revit Test Project',$,$,$,$,$,#4);",
    "#10=IFCBUILDINGSTOREY('STOREY_01',$,'Level 1',$,$,$,$,$,.ELEMENT.,0.);",
    "#11=IFCBUILDINGSTOREY('STOREY_02',$,'Level 2',$,$,$,$,$,.ELEMENT.,3500.);",
    // Minimal 3D extruded solid geometry for Wall A and Wall B so web-ifc streams real meshes
    '#50=IFCCARTESIANPOINT((0.,0.,0.));',
    '#51=IFCDIRECTION((0.,0.,1.));',
    '#52=IFCDIRECTION((1.,0.,0.));',
    '#53=IFCAXIS2PLACEMENT3D(#50,#51,#52);',
    '#54=IFCLOCALPLACEMENT($,#53);',
    '#55=IFCCARTESIANPOINT((0.,0.));',
    '#56=IFCAXIS2PLACEMENT2D(#55,$);',
    '#57=IFCRECTANGLEPROFILEDEF(.AREA.,$,#56,12500.,250.);',
    '#58=IFCEXTRUDEDAREASOLID(#57,#53,#51,3400.);',
    '#59=IFCSHAPEREPRESENTATION(#60,\'Body\',\'SweptSolid\',(#58));',
    '#60=IFCGEOMETRICREPRESENTATIONCONTEXT($,\'Model\',3,1.E-5,#53,$);',
    '#61=IFCPRODUCTDEFINITIONSHAPE($,$,(#59));',
    '#62=IFCRECTANGLEPROFILEDEF(.AREA.,$,#56,3750.,150.);',
    '#63=IFCEXTRUDEDAREASOLID(#62,#53,#51,3000.);',
    '#64=IFCSHAPEREPRESENTATION(#60,\'Body\',\'SweptSolid\',(#63));',
    '#65=IFCPRODUCTDEFINITIONSHAPE($,$,(#64));',
    // Elements defined in order Wall A, Wall B, Column C
    "#100=IFCWALL('WALL_A_GUID',$,'Basic Wall: Exterior 300mm',$,'Exterior 300mm',#54,#61,'101');",
    "#101=IFCWALL('WALL_B_GUID',$,'Basic Wall: Interior 150mm',$,'Interior 150mm',#54,#65,'102');",
    "#102=IFCCOLUMN('COL_C_GUID',$,'Concrete-Rectangular-Column: 400x400',$,'400x400',$,$,'201');",
    "#103=IFCDOOR('DOOR_D_GUID',$,'Single-Flush: 900x2100',$,'900x2100',$,$,'301');",
    // Spatial containment assigns actual storeys
    "#150=IFCRELCONTAINEDINSPATIALSTRUCTURE('REL_ST1',$,$,$,(#100,#102,#103),#10);",
    "#151=IFCRELCONTAINEDINSPATIALSTRUCTURE('REL_ST2',$,$,$,(#101),#11);",
    // Quantities defined deliberately OUT OF ORDER (Wall B BEFORE Wall A!) to prove relational graph matching
    "#200=IFCQUANTITYAREA('NetSideArea',$,$,11.25,$);",
    "#201=IFCQUANTITYLENGTH('Length',$,$,3750.,$);",
    "#202=IFCQUANTITYVOLUME('NetVolume',$,$,1.688,$);",
    "#210=IFCELEMENTQUANTITY('QTO_B',$,'Qto_WallBaseQuantities',$,'BaseQuantities',(#200,#201,#202));",
    "#220=IFCQUANTITYAREA('NetSideArea',$,$,42.5,$);",
    "#221=IFCQUANTITYLENGTH('Length',$,$,12500.,$);",
    "#222=IFCQUANTITYLENGTH('Height',$,$,3400.,$);",
    "#223=IFCELEMENTQUANTITY('QTO_A',$,'Qto_WallBaseQuantities',$,'BaseQuantities',(#220,#221,#222));",
    "#230=IFCQUANTITYVOLUME('NetVolume',$,$,0.56,$);",
    "#231=IFCQUANTITYLENGTH('Length',$,$,3500.,$);",
    "#232=IFCELEMENTQUANTITY('QTO_C',$,'Qto_ColumnBaseQuantities',$,'BaseQuantities',(#230,#231));",
    // Common PSet + Type PSet + Revit Schedule PSet
    "#300=IFCPROPERTYSINGLEVALUE('IsExternal',$,IFCBOOLEAN(.T.),$);",
    "#301=IFCPROPERTYSINGLEVALUE('LoadBearing',$,IFCBOOLEAN(.T.),$);",
    "#302=IFCPROPERTYSINGLEVALUE('FireRating',$,IFCLABEL('REI 120'),$);",
    "#310=IFCPROPERTYSET('PSET_WC_A',$,'Pset_WallCommon',$,(#300,#301,#302));",
    "#320=IFCPROPERTYSINGLEVALUE('Mark',$,IFCTEXT('W-01'),$);",
    "#321=IFCPROPERTYSINGLEVALUE('Cost_Group',$,IFCTEXT('Masonry Exterior'),$);",
    "#322=IFCPROPERTYSINGLEVALUE('Area_m2',$,IFCREAL(42.5),$);",
    "#330=IFCPROPERTYSET('SCHED_WALL_A',$,'Wall Schedule',$,(#320,#321,#322));",
    "#340=IFCPROPERTYSINGLEVALUE('Mark',$,IFCTEXT('W-02'),$);",
    "#341=IFCPROPERTYSINGLEVALUE('Cost_Group',$,IFCTEXT('Drywall Partition'),$);",
    "#342=IFCPROPERTYSINGLEVALUE('Area_m2',$,IFCREAL(11.25),$);",
    "#350=IFCPROPERTYSET('SCHED_WALL_B',$,'Wall Schedule',$,(#340,#341,#342));",
    "#360=IFCPROPERTYSINGLEVALUE('Reference',$,IFCLABEL('D-01'),$);",
    "#361=IFCPROPERTYSET('PSET_DOOR_TYPE',$,'Pset_DoorCommon',$,(#360));",
    "#370=IFCDOORTYPE('TYPE_DOOR_1',$,'Door 90x210',$,$,(#361),$,$,$,.DOOR.,.SINGLE_SWING_LEFT.,$,$);",
    // Relational links (IsDefinedBy)
    "#400=IFCRELDEFINESBYPROPERTIES('REL_QA',$,$,$,(#100),#223);",
    "#401=IFCRELDEFINESBYPROPERTIES('REL_QB',$,$,$,(#101),#210);",
    "#402=IFCRELDEFINESBYPROPERTIES('REL_QC',$,$,$,(#102),#232);",
    "#403=IFCRELDEFINESBYPROPERTIES('REL_PA',$,$,$,(#100),#310);",
    "#404=IFCRELDEFINESBYPROPERTIES('REL_SA',$,$,$,(#100),#330);",
    "#405=IFCRELDEFINESBYPROPERTIES('REL_SB',$,$,$,(#101),#350);",
    "#406=IFCRELDEFINESBYTYPE('REL_TD',$,$,$,(#103),#370);",
    'ENDSEC;',
    'END-ISO-10303-21;',
  ].join('\n');

  it('extracts out-of-order BaseQuantities, mixed units, storeys, common PSets, type PSets, and schedules via IFCRELDEFINESBYPROPERTIES', () => {
    const res = parseBimSourceFile('revit-export.ifc', Buffer.from(revitIfc4Fixture, 'utf8'));
    assert.equal(res.error, undefined);
    assert.equal(res.schemaVersion, 'IFC4');
    assert.equal(res.validationReport.unitDetected, 'mm');
    assert.equal(res.validationReport.parsedFlags.quantities, true);
    assert.equal(res.validationReport.parsedFlags.properties, true);
    assert.equal(res.validationReport.status, 'ready');
    assert.equal(res.stories.length, 2);
    assert.equal(res.stories[1].elevation, 3.5);

    const wallA = res.elements.find((e) => e.globalId === 'WALL_A_GUID')!;
    const wallB = res.elements.find((e) => e.globalId === 'WALL_B_GUID')!;
    const colC = res.elements.find((e) => e.globalId === 'COL_C_GUID')!;
    const doorD = res.elements.find((e) => e.globalId === 'DOOR_D_GUID')!;

    // Out-of-order Qto must bind accurately to each element (never swapped!)
    assert.equal(wallA.value, 42.5);
    assert.equal(wallA.ifcQuantityName, 'NetSideArea');
    assert.equal(wallA.ifcQuantities?.Length, 12.5); // 12500 mm -> 12.5 m
    assert.equal(wallA.source, 'ifc_model');
    assert.equal(wallA.storey, 'Level 1');
    assert.equal(wallA.psets?.isExternal, true);
    assert.equal(wallA.psets?.loadBearing, true);
    assert.equal(wallA.psets?.fireRating, 'REI 120');

    assert.equal(wallB.value, 11.25);
    assert.equal(wallB.ifcQuantities?.Length, 3.75); // 3750 mm -> 3.75 m
    assert.equal(wallB.ifcQuantities?.NetVolume, 1.688); // m3 NOT double-scaled!
    assert.equal(wallB.storey, 'Level 2');

    assert.equal(colC.value, 0.56);
    assert.equal(colC.normalizedUnit, 'مترمکعب');
    assert.equal(colC.ifcQuantities?.Length, 3.5);

    // Door inherited Pset_DoorCommon via IFCRELDEFINESBYTYPE
    assert.equal(doorD.psets?.reference, 'D-01');

    // Revit "Export schedules as property sets" reconstructed into tabular Schedule
    const wallSchedule = res.schedules.find((s) => s.name === 'Wall Schedule');
    assert.ok(wallSchedule, 'Expected Wall Schedule reconstructed from property sets');
    assert.equal(wallSchedule.rows.length, 2);
    assert.ok(wallSchedule.columns.includes('Mark'));
    assert.ok(wallSchedule.columns.includes('Cost_Group'));
    assert.ok(wallSchedule.columns.includes('Area_m2'));

    // Per-category takeoff summary
    const summary = buildCategoryTakeoffSummary(res.elements);
    const wallSummary = summary.find((s) => s.category === 'IfcWall')!;
    const colSummary = summary.find((s) => s.category === 'IfcColumn')!;
    const doorSummary = summary.find((s) => s.category === 'IfcDoor')!;
    assert.equal(wallSummary.elementCount, 2);
    assert.equal(wallSummary.qtoElementCount, 2);
    assert.equal(wallSummary.totalAreaM2, 53.75);
    assert.equal(colSummary.totalVolumeM3, 0.56);
    assert.equal(doorSummary.totalCount, 1);
  });

  it('emits exact Revit Export quantities warning when IFC has zero IfcElementQuantity', () => {
    const noQtoIfc = [
      'ISO-10303-21;',
      'HEADER;',
      "FILE_SCHEMA(('IFC4'));",
      'ENDSEC;',
      'DATA;',
      '#1=IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.);',
      "#10=IFCWALL('W_NO_QTO',$,'Wall Without Qto',$,$,$,$,$);",
      'ENDSEC;',
      'END-ISO-10303-21;',
    ].join('\n');

    const res = parseBimSourceFile('no-qto.ifc', Buffer.from(noQtoIfc, 'utf8'));
    assert.equal(res.validationReport.parsedFlags.quantities, false);
    assert.equal(res.validationReport.status, 'partially_readable');
    assert.ok(res.validationReport.warnings.includes(REVIT_NO_QUANTITIES_WARNING));
  });

  it('parses Revit sheets.json manifest and RFC-4180 CSV schedules accurately', () => {
    const manifest = JSON.stringify({
      sheets: [
        { name: 'A-101 - Floor Plan', file: 'A-101.pdf', discipline: 'Architecture' },
        { name: 'S-201 - Framing Plan', file: 'S-201.dwg', discipline: 'Structure', scale: '1:50' },
      ],
    });
    const parsedManifest = parseSheetsManifestJson(manifest);
    assert.equal(parsedManifest.warnings.length, 0);
    assert.equal(parsedManifest.sheets.length, 2);
    assert.equal(parsedManifest.sheets[0].code, 'A-101');
    assert.equal(parsedManifest.sheets[0].title, 'Floor Plan');
    assert.equal(parsedManifest.sheets[0].file, 'A-101.pdf');
    assert.equal(parsedManifest.sheets[0].discipline, 'Architecture');
    assert.equal(parsedManifest.sheets[1].scale, '1:50');

    const csv = '\uFEFF"Mark","Type","Area, m2"\r\n"W-01","Exterior 300mm","42.5"\r\n"W-02","Interior 150mm","11.25"';
    const matrix = parseCsvMatrix(csv);
    assert.equal(matrix.length, 3);
    assert.deepEqual(matrix[0], ['Mark', 'Type', 'Area, m2']);
    assert.deepEqual(matrix[1], ['W-01', 'Exterior 300mm', '42.5']);

    // Zero-dependency XLSX round-trip check (no external xlsx/exceljs package required)
    const xlsxBuf = buildMinimalXlsxBuffer([
      ['Mark', 'Family', 'NetSideArea', 'NetVolume'],
      ['W-01', 'Exterior Wall 300mm', '42.5', '12.75'],
      ['C-01', 'Concrete Column 400x400', '4.8', '0.56'],
    ]);
    const xlsxRows = readXlsxFirstSheetRows(xlsxBuf);
    assert.equal(xlsxRows.length, 3);
    assert.deepEqual(xlsxRows[0].cells, ['Mark', 'Family', 'NetSideArea', 'NetVolume']);
    assert.deepEqual(xlsxRows[1].cells, ['W-01', 'Exterior Wall 300mm', '42.5', '12.75']);

    // Unit labeling for UI inspector & CSV export headers
    assert.equal(getQuantityUnitInfo('NetSideArea').symbol, 'm²');
    assert.equal(getQuantityUnitInfo('NetVolume').symbol, 'm³');
    assert.equal(getQuantityUnitInfo('Length').symbol, 'm');
    assert.equal(getQuantityUnitInfo('GrossWeight').symbol, 'kg');
    assert.equal(getQuantityUnitInfo('Count').symbol, 'EA');
    assert.equal(formatScheduleHeaderWithUnit('NetSideArea'), 'NetSideArea (m²)');
    assert.equal(formatScheduleHeaderWithUnit('Length'), 'Length (m)');
    assert.equal(formatScheduleHeaderWithUnit('Area_m2'), 'Area_m2');
    assert.equal(formatScheduleHeaderWithUnit('Mark'), 'Mark');
  });

  it('extracts BaseQuantities, storeys, and schedules live through web-ifc WASM', async () => {
    const buf = Buffer.from(revitIfc4Fixture, 'utf8');
    const wasmRes = await parseIfcBufferWithWebIfc(new Uint8Array(buf), '');
    assert.equal(wasmRes.schemaVersion, 'IFC4');
    assert.equal(wasmRes.unitDetected, 'mm');
    assert.equal(wasmRes.hasExplicitQuantities, true);
    assert.equal(wasmRes.hasPropertySets, true);
    assert.equal(wasmRes.stories.length, 2);
    const wallSched = wasmRes.schedules.find((s) => s.name === 'Wall Schedule');
    assert.ok(wallSched, 'Expected Wall Schedule from web-ifc WASM');
    assert.equal(wallSched.rows.length, 2);
    // Verify real streamed 3D meshes carry exact out-of-order BaseQuantities, Common PSets, and Storeys!
    assert.ok(wasmRes.meshes.length >= 2, `Expected >=2 meshes, got ${wasmRes.meshes.length}`);
    const wA = wasmRes.elements.find((e) => e.globalId === 'WALL_A_GUID');
    const wB = wasmRes.elements.find((e) => e.globalId === 'WALL_B_GUID');
    assert.ok(wA && wB, 'Expected Wall A and Wall B in web-ifc elements');
    assert.equal(wA.value, 42.5);
    assert.equal(wA.ifcQuantityName, 'NetSideArea');
    assert.equal(wA.ifcQuantities?.Length, 12.5);
    assert.equal(wA.ifcQuantities?.Height, 3.4);
    assert.equal(wA.storey, 'Level 1');
    assert.equal(wA.psets?.isExternal, true);
    assert.equal(wA.psets?.fireRating, 'REI 120');
    assert.equal(wB.value, 11.25);
    assert.equal(wB.ifcQuantities?.Length, 3.75);
    assert.equal(wB.ifcQuantities?.NetVolume, 1.688);
    assert.equal(wB.storey, 'Level 2');
  });
});

