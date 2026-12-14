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

