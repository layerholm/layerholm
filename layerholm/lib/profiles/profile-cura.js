// Map Cura material profiles (.xml.fdm_material, Cura: Preferences › Materials › Export) onto the inner model.
// Structure: <fdmmaterial> › <metadata> (name/brand, material, color, label; color_code) · <properties> (density, diameter)
// · <settings> (<setting key="print temperature">…, per printer under <machine>). Read with the own XML reader
// (lib/util/xml-reader.js, without DOCTYPE/entities).
import { parseXml, xmlKind, xmlChildren, xmlText } from '../util/xml-reader.js';
import { EXTRA_FIELD, ProfileError, SOURCE_FIELD, materialNormal, setIf } from './profile-model.js';

// Cura setting → key in the inner model (Bambu Studio)
const CURA_SETTINGS = new Map([
  ['print temperature', 'nozzle_temperature'], ['material_print_temperature_layer_0', 'nozzle_temperature_initial_layer'],
  ['heated bed temperature', 'hot_plate_temp'], ['material_bed_temperature_layer_0', 'hot_plate_temp_initial_layer'],
  ['build volume temperature', 'chamber_temperatures'], ['print cooling', 'fan_max_speed'],
  ['retraction amount', 'filament_retraction_length'], ['retraction speed', 'filament_retraction_speed'],
]);
const FLOW_SETTING = 'material_flow'; // Cura: flow in percent, Bambu: factor
const PERCENT = 100;
const WITHOUT_COLOR = 'Generic';         // Cura calls the color of standard materials "Generic"
const FALLBACK_NAME = 'Cura-Material';

/**
 * Name of the material: "label", otherwise brand, material and color.
 * @param {import('../util/xml-reader.js').XmlNode|null} name <name> element from <metadata>
 * @returns {string}
 */
function curaName(name) {
  const label = xmlText(xmlKind(name, 'label'));
  if (label) return label;
  const color = xmlText(xmlKind(name, 'color'));
  const parts = [xmlText(xmlKind(name, 'brand')), xmlText(xmlKind(name, 'material')), color === WITHOUT_COLOR ? '' : color];
  return parts.filter(Boolean).join(' ') || FALLBACK_NAME;
}

/**
 * Settings of a section as key → value (<setting key="…">value</setting>, also cura:setting).
 * @param {import('../util/xml-reader.js').XmlNode|null} node <settings> or <machine>
 * @returns {Map<string, string>}
 */
const settingsOut = (node) => new Map(xmlChildren(node, 'setting').filter((s) => s.attrs.key).map((s) => [s.attrs.key, xmlText(s)]));

/**
 * Take over one Cura setting into the model (known ones onto Bambu keys, others under "Other").
 * @param {Record<string, any>} j inner model
 * @param {Record<string, string>} extra values without a counterpart
 * @param {string} key Cura key
 * @param {string} value value
 * @returns {void}
 */
function settingAdopt(j, extra, key, value) {
  const target = CURA_SETTINGS.get(key);
  if (target) return setIf(j, target, value);
  const percent = Number(value);
  if (key === FLOW_SETTING && Number.isFinite(percent) && value !== '') return setIf(j, 'filament_flow_ratio', String(percent / PERCENT));
  setIf(extra, key, value);
}

/**
 * Values per printer (<machine>) under "Other", with the printer name in front.
 * @param {import('../util/xml-reader.js').XmlNode|null} settings <settings>
 * @param {Record<string, string>} extra values without a counterpart
 * @returns {void}
 */
function printerValues(settings, extra) {
  for (const machine of xmlChildren(settings, 'machine')) {
    const ids = xmlChildren(machine, 'machine_identifier').map((m) => m.attrs.product).filter(Boolean);
    const printer = ids.join(', ') || 'Drucker';
    for (const [key, value] of settingsOut(machine)) setIf(extra, `${printer}: ${key}`, value);
  }
}

/**
 * Take over data from <metadata> and <properties> into the model.
 * @param {import('../util/xml-reader.js').XmlNode} root <fdmmaterial>
 * @param {Record<string, any>} j inner model
 * @param {Record<string, string>} extra values without a counterpart
 * @returns {void}
 */
function masterData(root, j, extra) {
  const meta = xmlKind(root, 'metadata'), props = xmlKind(root, 'properties');
  const name = xmlKind(meta, 'name');
  const material = xmlText(xmlKind(name, 'material'));
  setIf(j, 'filament_vendor', xmlText(xmlKind(name, 'brand')));
  setIf(j, 'filament_type', materialNormal(material));
  if (j.filament_type !== material) setIf(extra, 'material', material);
  const color = xmlText(xmlKind(meta, 'color_code'));
  setIf(j, 'default_filament_colour', color);
  setIf(j, 'filament_colour', color);
  setIf(j, 'filament_density', xmlText(xmlKind(props, 'density')));
  setIf(j, 'filament_diameter', xmlText(xmlKind(props, 'diameter')));
  setIf(extra, 'weight', xmlText(xmlKind(props, 'weight')));
  for (const key of ['description', 'adhesion_info']) setIf(extra, key, xmlText(xmlKind(meta, key)));
}

/**
 * Read a Cura material profile.
 * @param {string} text content of the .xml.fdm_material
 * @returns {Record<string, any>} inner model (keys like Bambu Studio, source "cura")
 * @throws {import('../util/xml-reader.js').XmlError|ProfileError} on broken XML, DOCTYPE or other XML
 */
export function curaProfile(text) {
  const root = parseXml(text);
  if (root.name !== 'fdmmaterial') throw new ProfileError('Die XML-Datei ist kein Cura-Materialprofil (Layerholm erwartet <fdmmaterial>, Endung .xml.fdm_material).');
  /** @type {Record<string, string>} */
  const extra = {};
  /** @type {Record<string, any>} */
  const j = { type: 'filament', name: curaName(xmlKind(xmlKind(root, 'metadata'), 'name')), [SOURCE_FIELD]: 'cura' };
  masterData(root, j, extra);
  const settings = xmlKind(root, 'settings');
  for (const [key, value] of settingsOut(settings)) settingAdopt(j, extra, key, value);
  printerValues(settings, extra);
  j[EXTRA_FIELD] = extra;
  return j;
}
