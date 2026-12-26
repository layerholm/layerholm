// 3MF writer for Bambu Studio: places finished print parts (slot holders, QR lids, color swatches, own clips) in a grid on
// one print plate and writes meshes, placement and filament per part (white = filament 1, black = filament 2) as ZIP.
// Entry point: model3mf(items, { title, safe }) with items = [{ name, parts }] (parts from capParts, holderParts, swatchParts,
// clipParts). Used by lib/library/lid.js, lib/labels/label-sheet.js, lib/labels/compartment-labels.js and lib/inventory/slot-holder.js (holder3mf).
import { zipFiles } from '../util/zip.js';
import { BOX_TRIANGLES } from '../labels/pixel-font.js';
import { HttpError } from '../http/http-error.js';
import { formatNumber } from '../profiles/basic-shapes.js';

/** @typedef {import('../profiles/basic-shapes.js').Shape} Shape */
/** @typedef {import('../profiles/basic-shapes.js').Parts} Parts */

// ---------------------------------------------------------------- Mesh output
/** Vertices and triangles of a component (boxes are split into 8 vertices and 12 triangles). @param {Shape} s @returns {{ V: number[][], T: number[][] }} */
function shapeMesh(s) {
  if (s.kind !== 'box') return { V: s.V, T: s.T };
  const [x0, y0, z0, x1, y1, z1] = s.v;
  return { V: [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], T: BOX_TRIANGLES };
}

/**
 * Merge all components into one mesh, centered around (dx, dy) and turned 180° around Z.
 * @param {Shape[]} shapes
 * @param {number} dx
 * @param {number} dy
 * @returns {{ V: number[][], T: number[][] }}
 */
function shapesToMesh(shapes, dx, dy) {
  const V = [], T = [];
  for (const s of shapes) {
    const base = V.length;
    const mesh = shapeMesh(s);
    V.push(...mesh.V);
    for (const t of mesh.T) T.push(t.map((i) => i + base));
  }
  // turn 180° around Z (a real rotation, not a mirror): the top edge of the label lies at the back in the slicer
  return { V: V.map(([x, y, z]) => [dx - x, dy - y, z]), T };
}

// ---------------------------------------------------------------- 3MF (Bambu Studio)
// items: [{ name, parts }]  →  Buffer (.3mf); filament 1 = body (white), filament 2 = QR/text (black)
// Bambu Lab H2C: plate 330 × 320 mm; the left nozzle reaches x 0–325, the right one x 25–330.
// Everything is centered in the area both nozzles reach (with a gap to the edge and to the wrap detection at the back).
const SAFE = { x0: 33, x1: 317, y0: 10, y1: 300 };
const PLATE_GAP = 6;          // gap between the parts on the plate (mm)
const FIRST_OBJECT_ID = 1000; // object IDs are separate from the mesh IDs (from 1)
const MODEL_NAMESPACES = 'xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"'
  + ' xmlns:BambuStudio="http://schemas.bambulab.com/package/2021"'
  + ' xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06" requiredextensions="p"';
const CONTENT_TYPES_XML = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
 <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
 <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>
 <Default Extension="config" ContentType="text/xml"/>
</Types>`;
/** Relationship file (.rels) with a reference to a 3D model. @param {string} target @returns {string} */
const relsXml = (target) => `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
 <Relationship Target="${target}" Id="rel-1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>
</Relationships>`;

/** Umlauts and sharp s as ASCII. @type {Record<string, string>} */
const ASCII_UMLAUTS = { '\u00C4': 'Ae', '\u00D6': 'Oe', '\u00DC': 'Ue', '\u00E4': 'ae', '\u00F6': 'oe', '\u00FC': 'ue', '\u00DF': 'ss' };

/** Text for Bambu Studio XML: Bambu Studio does not read the names as UTF-8, so ASCII only, XML safe. @param {unknown} s @returns {string} */
const asciiXml = (s) => String(s).replace(/[\u00C4\u00D6\u00DC\u00E4\u00F6\u00FC\u00DF]/g, (c) => ASCII_UMLAUTS[c])
  .replace(/[^\x20-\x7e]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

/**
 * One object on the plate: name (visible in Bambu Studio) and its parts.
 * @typedef {{ name?: string, parts: Parts }} PlateItem
 */

/**
 * Grid on the plate: cells of equal size (largest part), centered in the safe area.
 * @param {PlateItem[]} items
 * @param {{ x0: number, x1: number, y0: number, y1: number }} safe
 * @returns {{ w: number, h: number, cols: number, x0: number, y0: number }}
 * @throws {HttpError} (status 400) if not everything fits on the plate
 */
function plateGrid(items, safe) {
  const w = Math.max(...items.map((b) => b.parts.size[0])), h = Math.max(...items.map((b) => b.parts.size[1]));
  const areaW = safe.x1 - safe.x0, areaH = safe.y1 - safe.y0;
  const cols = Math.max(1, Math.floor((areaW + PLATE_GAP) / (w + PLATE_GAP)));
  const rows = Math.ceil(items.length / cols);
  const totalW = Math.min(cols, items.length) * (w + PLATE_GAP) - PLATE_GAP, totalH = rows * (h + PLATE_GAP) - PLATE_GAP;
  if (totalH > areaH) {
    const fit = cols * Math.floor((areaH + PLATE_GAP) / (h + PLATE_GAP));
    throw new HttpError(400, `Passt nicht auf eine Druckplatte: höchstens ${fit} Stück pro Datei, auf mehrere Dateien aufteilen`);
  }
  return { w, h, cols, x0: safe.x0 + (areaW - totalW) / 2, y0: safe.y0 + (areaH + totalH) / 2 };
}

/** A mesh as a 3MF object. @param {number} id @param {{ V: number[][], T: number[][] }} mesh @returns {string} */
function meshObjectXml(id, mesh) {
  const vertices = mesh.V.map(([x, y, z]) => `<vertex x="${formatNumber(x)}" y="${formatNumber(y)}" z="${formatNumber(z)}"/>`).join('');
  const triangles = mesh.T.map(([a, b, c]) => `<triangle v1="${a}" v2="${b}" v3="${c}"/>`).join('');
  return `<object id="${id}" type="model"><mesh><vertices>${vertices}</vertices><triangles>${triangles}</triangles></mesh></object>`;
}

/**
 * Placed object for 3dmodel.model and model_settings.config.
 * @typedef {{ objId: number, partIds: Array<[number, number]>, tx: number, ty: number, name: string }} PlacedObject
 */

/**
 * Create meshes (white = filament 1, black = filament 2) and placement per object.
 * @param {PlateItem[]} items
 * @param {{ w: number, h: number, cols: number, x0: number, y0: number }} grid
 * @returns {{ meshXml: string[], objects: PlacedObject[] }}
 */
function placeObjects(items, grid) {
  const meshXml = [], objects = [];
  let nextMeshId = 1;
  items.forEach(({ name, parts }, i) => {
    const partIds = [];
    for (const [shapes, extruder] of /** @type {Array<[Shape[], number]>} */ ([[parts.white, 1], [parts.black, 2]])) {
      if (!shapes.length) continue;
      // center the parts at the object origin
      const meshId = nextMeshId++;
      meshXml.push(meshObjectXml(meshId, shapesToMesh(shapes, parts.size[0] / 2, parts.size[1] / 2)));
      partIds.push([meshId, extruder]);
    }
    const col = i % grid.cols, row = Math.floor(i / grid.cols);
    const tx = grid.x0 + col * (grid.w + PLATE_GAP) + grid.w / 2, ty = grid.y0 - row * (grid.h + PLATE_GAP) - grid.h / 2;
    objects.push({ objId: FIRST_OBJECT_ID + i, partIds, tx, ty, name: name || `Objekt ${i + 1}` });
  });
  return { meshXml, objects };
}

/** File 3D/Objects/object_1.model with all meshes (connected template). @param {string[]} meshXml @returns {string} */
function objectsModelXml(meshXml) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" ${MODEL_NAMESPACES}>
 <metadata name="BambuStudio:3mfVersion">1</metadata>
 <resources>
${meshXml.join('\n')}
 </resources>
 <build/>
</model>`;
}

/**
 * Main model 3D/3dmodel.model: objects made of parts and their position on the plate (connected template).
 * @param {PlacedObject[]} objects
 * @param {string} title
 * @returns {string}
 */
function mainModelXml(objects, title) {
  /**
   * Reference to a mesh in object_1.model (without offset).
   * @param {[number, number]} part mesh ID and filament
   * @returns {string}
   */
  const componentXml = ([partId]) => `<component p:path="/3D/Objects/object_1.model" objectid="${partId}" transform="1 0 0 0 1 0 0 0 1 0 0 0"/>`;
  const components = objects.map((o) => `  <object id="${o.objId}" type="model"><components>${o.partIds.map(componentXml).join('')}</components></object>`);
  const buildItems = objects.map((o) => `  <item objectid="${o.objId}" transform="1 0 0 0 1 0 0 0 1 ${formatNumber(o.tx)} ${formatNumber(o.ty)} 0" printable="1"/>`);
  return `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" ${MODEL_NAMESPACES}>
 <metadata name="Title">${asciiXml(title)}</metadata>
 <resources>
${components.join('\n')}
 </resources>
 <build>
${buildItems.join('\n')}
 </build>
</model>`;
}

/** Bambu Studio settings of an object: name and filament per part (connected template). @param {PlacedObject} o @returns {string} */
function objectSettingsXml(o) {
  const partName = (extruder) => (extruder === 1 ? 'Schild' : 'QR-Code');
  return `  <object id="${o.objId}">
    <metadata key="name" value="${asciiXml(o.name)}"/>
    <metadata key="extruder" value="1"/>
${o.partIds.map(([pid, ext]) => `    <part id="${pid}" subtype="normal_part">
      <metadata key="name" value="${partName(ext)}"/>
      <metadata key="matrix" value="1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 1"/>
      <metadata key="extruder" value="${ext}"/>
    </part>`).join('\n')}
  </object>`;
}

/** Bambu Studio settings: names/filament per part and all objects on plate 1. @param {PlacedObject[]} objects @param {string} title @returns {string} */
function modelSettingsXml(objects, title) {
  const plateItems = objects.map((o) => `    <model_instance>
      <metadata key="object_id" value="${o.objId}"/>
      <metadata key="instance_id" value="0"/>
    </model_instance>`);
  return `<?xml version="1.0" encoding="UTF-8"?>
<config>
${objects.map(objectSettingsXml).join('\n')}
  <plate>
    <metadata key="plater_id" value="1"/>
    <metadata key="plater_name" value="${asciiXml(title)}"/>
    <metadata key="locked" value="false"/>
${plateItems.join('\n')}
  </plate>
</config>`;
}

/**
 * Places finished parts (holders, lids, tags, own clips) on a print plate and delivers the Bambu Studio 3MF.
 * @param {PlateItem[]} items
 * @param {{ title: string, safe?: { x0: number, x1: number, y0: number, y1: number } }} options title = title and plate name
 * @returns {Buffer}
 * @throws {HttpError} (status 400) if not everything fits on the plate
 */
export function model3mf(items, { title, safe = SAFE }) {
  const grid = plateGrid(items, safe);
  const { meshXml, objects } = placeObjects(items, grid);
  return zipFiles([
    ['[Content_Types].xml', CONTENT_TYPES_XML],
    ['_rels/.rels', relsXml('/3D/3dmodel.model')],
    ['3D/3dmodel.model', mainModelXml(objects, title)],
    ['3D/_rels/3dmodel.model.rels', relsXml('/3D/Objects/object_1.model')],
    ['3D/Objects/object_1.model', objectsModelXml(meshXml)],
    ['Metadata/model_settings.config', modelSettingsXml(objects, title)],
  ]);
}
