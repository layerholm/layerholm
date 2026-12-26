// Structure of the filament settings as in Bambu Studio (tab › group › field), labels from the German Bambu Studio translation.
// [key, label, unit, kind] where kind: 'bool' (on/off), 'pct' (value already contains %), 'text'
/**
 * Two rows for a bed temperature: first layer and other layers.
 * @param {string} key key in the Bambu profile
 * @param {string} name display name of the build plate
 * @returns {Array<[string, string, string]>}
 */
const plate = (key, name) => [[`${key}_initial_layer`, `${name} · Erste Schicht`, '°C'], [key, `${name} · Andere Schichten`, '°C']];
export const TABS = [
  ['Filament', [
    ['Grundlegende Informationen', [
      ['filament_type', 'Typ', '', 'text'], ['filament_vendor', 'Hersteller', '', 'text'], ['filament_soluble', 'Lösliches Material', '', 'bool'],
      ['filament_is_support', 'Stützmaterial', '', 'bool'], ['required_nozzle_HRC', 'Erforderliche Düse HRC', ''], ['default_filament_colour', 'Standardfarbe', '', 'text'],
      ['filament_diameter', 'Durchmesser', 'mm'], ['filament_adhesiveness_category', 'Haftfähigkeitskategorie', ''], ['filament_flow_ratio', 'Flussverhältnis', ''],
      ['enable_pressure_advance', 'Pressure Advance aktivieren', '', 'bool'], ['pressure_advance', 'Pressure advance', ''], ['filament_density', 'Dichte', 'g/cm³'],
      ['filament_shrink', 'Schrumpfung (XY)', '', 'pct'], ['filament_velocity_adaptation_factor', 'Geschwindigkeits-Anpassungsfaktor', ''],
      ['filament_cost', 'Preis', '€/kg'], ['temperature_vitrification', 'Erweichungstemperatur', '°C'], ['impact_strength_z', 'Schlagzähigkeit Z', 'kJ/m²'],
      ['filament_prime_volume', 'Spülvolumen', 'mm³'], ['filament_minimal_purge_on_wipe_tower', 'Minimale Wischmenge im Wischturm', 'mm³'],
    ]],
    ['Kammertemperatur', [['chamber_temperatures', 'Kammertemperatur', '°C'], ['activate_air_filtration', 'Luftfilterung aktivieren', '', 'bool']]],
    ['Drucktemperatur', [
      ['nozzle_temperature_range_low', 'Empfohlene Düsentemperatur · min', '°C'], ['nozzle_temperature_range_high', 'Empfohlene Düsentemperatur · max', '°C'],
      ['nozzle_temperature_initial_layer', 'Düse · Erste Schicht', '°C'], ['nozzle_temperature', 'Düse · Andere Schichten', '°C'],
    ]],
    ['Druckbetttemperatur', [
      ...plate('cool_plate_temp', 'Cool Plate/PLA Plate'), ...plate('supertack_plate_temp', 'Cool Plate SuperTack'), ...plate('eng_plate_temp', 'Engineering Plate'),
      ...plate('hot_plate_temp', 'Smooth PEI Plate / High Temp Plate'), ...plate('textured_plate_temp', 'Textured PEI Plate'),
    ]],
    ['Volumetrische Geschwindigkeitsbegrenzung', [
      ['filament_adaptive_volumetric_speed', 'Adaptive volumetrische Geschwindigkeit', '', 'bool'], ['filament_max_volumetric_speed', 'Maximale Volumengeschwindigkeit', 'mm³/s'],
      ['volumetric_speed_coefficients', 'Koeffizienten der Volumengeschwindigkeit', '', 'text'],
    ]],
    ['Maßkompensation (Schrumpfung)', [
      ['hole_coef_1', 'Loch · Koeffizient 1', ''], ['hole_coef_2', 'Loch · Koeffizient 2', ''], ['hole_coef_3', 'Loch · Koeffizient 3', ''],
      ['hole_limit_min', 'Loch · Grenze min', 'mm'], ['hole_limit_max', 'Loch · Grenze max', 'mm'],
      ['counter_coef_1', 'Kontur · Koeffizient 1', ''], ['counter_coef_2', 'Kontur · Koeffizient 2', ''], ['counter_coef_3', 'Kontur · Koeffizient 3', ''],
      ['counter_limit_min', 'Kontur · Grenze min', 'mm'], ['counter_limit_max', 'Kontur · Grenze max', 'mm'],
      ['diameter_limit', 'Durchmesser-Grenze', 'mm'], ['circle_compensation_speed', 'Kreis-Kompensation · Geschwindigkeit', 'mm/s'],
    ]],
    ['Trocknung', [
      ['filament_dev_ams_drying_temperature', 'AMS-Trocknung · Temperatur', '°C'], ['filament_dev_ams_drying_time', 'AMS-Trocknung · Dauer', 'h'],
      ['filament_dev_ams_drying_ams_limitations', 'AMS-Trocknung · Einschränkungen', ''],
      ['filament_dev_ams_drying_heat_distortion_temperature', 'AMS-Trocknung · Wärmeformbeständigkeit', '°C'],
      ['filament_dev_drying_softening_temperature', 'Trocknung · Erweichungstemperatur', '°C'], ['filament_dev_drying_cooling_temperature', 'Trocknung · Abkühltemperatur', '°C'],
      ['filament_dev_chamber_drying_bed_temperature', 'Trocknen im Drucker · Betttemperatur', '°C'], ['filament_dev_chamber_drying_time', 'Trocknen im Drucker · Dauer', 'h'],
    ]],
    ['Filament Schrägnaht Einstellungen', [
      ['filament_scarf_seam_type', 'Schrägnaht-Typ', '', 'text'], ['filament_scarf_height', 'Schrägnaht Starthöhe', '', 'pct'],
      ['filament_scarf_gap', 'Schrägnaht Lücke', '', 'pct'], ['filament_scarf_length', 'Schrägnaht Länge', 'mm'],
    ]],
  ]],
  ['Kühlung', [
    ['Kühlung für bestimmte Schichten', [
      ['close_fan_the_first_x_layers', 'Keine Kühlung für die ersten', 'Schichten'], ['full_fan_speed_layer', 'Volle Lüfterdrehzahl ab Schicht', ''],
      ['first_x_layer_fan_speed', 'Lüfter in den ersten Schichten', '%'],
    ]],
    ['Bauteillüfter', [
      ['fan_min_speed', 'Minimale Lüftergeschwindigkeit', '%'], ['fan_cooling_layer_time', 'Minimale Lüftergeschwindigkeit · Schichtdauer', 's'],
      ['fan_max_speed', 'Maximale Lüftergeschwindigkeit', '%'], ['slow_down_layer_time', 'Maximale Lüftergeschwindigkeit · Schichtdauer', 's'],
      ['reduce_fan_stop_start_freq', 'Lüfter ständig laufen lassen', '', 'bool'], ['slow_down_for_layer_cooling', 'Verlangsamen für eine bessere Schichtkühlung', '', 'bool'],
      ['no_slow_down_for_cooling_on_outwalls', 'Außenwände nicht verlangsamen', '', 'bool'], ['slow_down_min_speed', 'Minimale Druckgeschwindigkeit', 'mm/s'],
      ['cooling_slowdown_logic', 'Verlangsamungs-Logik', '', 'text'], ['cooling_perimeter_transition_distance', 'Übergangsstrecke Wände', 'mm'],
      ['enable_overhang_bridge_fan', 'Zwangskühlung für Überhänge und Brücken', '', 'bool'], ['overhang_fan_threshold', 'Schwellenwert für die Kühlung von Überhängen', '', 'pct'],
      ['overhang_threshold_participating_cooling', 'Überhang-Schwelle für Kühlung', '', 'pct'], ['overhang_fan_speed', 'Lüftergeschwindigkeit für Überhänge', '%'],
      ['ironing_fan_speed', 'Lüfter beim Glätten', '%'], ['pre_start_fan_time', 'Lüfter vorab starten', 's'],
      ['first_x_layer_part_fan_speed', 'Bauteillüfter erste Schichten', '%'],
    ]],
    ['Hilfslüfter', [
      ['additional_cooling_fan_speed', 'Lüftergeschwindigkeit', '%'], ['close_additional_fan_first_x_layers', 'Aus für die ersten', 'Schichten'],
      ['additional_fan_full_speed_layer', 'Volle Drehzahl ab Schicht', ''], ['optional_cooling_fan_speed', 'Zusatzlüfter', '%'],
      ['close_optional_fan_first_x_layers', 'Zusatzlüfter aus für die ersten', 'Schichten'], ['optional_fan_full_speed_layer', 'Zusatzlüfter volle Drehzahl ab Schicht', ''],
      ['first_x_layer_optional_fan_speed', 'Zusatzlüfter erste Schichten', '%'],
    ]],
    ['Kammerlüfter', [['during_print_exhaust_fan_speed', 'Während des Drucks', '%'], ['complete_print_exhaust_fan_speed', 'Druck abgeschlossen', '%']]],
  ]],
  ['Überschreibung', [
    ['Rückzug', [
      ['filament_retraction_length', 'Länge', 'mm'], ['filament_z_hop', 'Z-Hop beim Rückzug', 'mm'], ['filament_z_hop_types', 'Z-Hop-Typ', '', 'text'],
      ['filament_retraction_speed', 'Rückzugsgeschwindigkeit', 'mm/s'], ['filament_deretraction_speed', 'Einzugsgeschwindigkeit', 'mm/s'],
      ['filament_retraction_minimum_travel', 'Schwellenwert für die Fahrstrecke', 'mm'], ['filament_retract_when_changing_layer', 'Zurückziehen beim Schichtwechsel', '', 'bool'],
      ['filament_wipe', 'Während des Rückzugs wischen', '', 'bool'], ['filament_wipe_distance', 'Wischabstand', 'mm'],
      ['filament_retract_before_wipe', 'Rückzugsmenge vor der Reinigung', '', 'pct'], ['filament_retract_restart_extra', 'Zusätzliche Länge beim Neustart', 'mm'],
      ['filament_long_retractions_when_cut', 'Langer Rückzug beim Schneiden', '', 'bool'], ['filament_retraction_distances_when_cut', 'Rückzugsdistanz beim Schneiden', 'mm'],
    ]],
    ['Geschwindigkeit', [
      ['override_process_overhang_speed', 'Überhanggeschwindigkeit überschreiben', '', 'bool'], ['filament_enable_overhang_speed', 'Verlangsamen bei Überhängen', '', 'bool'],
      ['filament_overhang_1_4_speed', 'Überhang 10–25 %', 'mm/s'], ['filament_overhang_2_4_speed', 'Überhang 25–50 %', 'mm/s'],
      ['filament_overhang_3_4_speed', 'Überhang 50–75 %', 'mm/s'], ['filament_overhang_4_4_speed', 'Überhang 75–100 %', 'mm/s'],
      ['filament_overhang_totally_speed', 'Überhang 100 %', 'mm/s'], ['filament_bridge_speed', 'Überbrückung', 'mm/s'],
    ]],
  ]],
  ['Erweitert', [
    ['G-Code', [['filament_start_gcode', 'Filament Start G-Code', '', 'text'], ['filament_end_gcode', 'Filament End G-Code', '', 'text']]],
    ['Anmerkungen', [['filament_notes', 'Anmerkungen', '', 'text']]],
  ]],
  ['Multi-Filament', [
    ['Filamentwechsel', [
      ['filament_change_length', 'Wechsel-Länge', 'mm'], ['filament_change_length_nc', 'Wechsel-Länge (ohne Schneiden)', 'mm'],
      ['filament_cooling_before_tower', 'Abkühlen vor dem Wischturm', '°C'], ['filament_pre_cooling_temperature', 'Vorkühltemperatur', '°C'],
      ['filament_pre_cooling_temperature_nc', 'Vorkühltemperatur (ohne Schneiden)', '°C'], ['filament_preheat_temperature_delta', 'Vorheiz-Differenz', '°C'],
      ['filament_pre_heating_enabled', 'Vorheizen', '', 'bool'], ['filament_flush_temp', 'Spültemperatur', '°C'],
      ['filament_flush_volumetric_speed', 'Spül-Volumengeschwindigkeit', 'mm³/s'],
      ['filament_ramming_volumetric_speed', 'Ramming-Volumengeschwindigkeit', 'mm³/s'], ['filament_ramming_travel_time', 'Ramming-Fahrzeit', 's'],
      ['filament_retract_length_nc', 'Rückzug beim Wechsel (ohne Schneiden)', 'mm'], ['long_retractions_when_ec', 'Langer Rückzug beim Extruderwechsel', '', 'bool'],
      ['retraction_distances_when_ec', 'Rückzug beim Extruderwechsel', 'mm'], ['filament_idle_travel_cooling_enabled', 'Kühlen bei Leerfahrt', '', 'bool'],
    ]],
    ['Wischturm', [
      ['filament_tower_interface_pre_extrusion_dist', 'Vor-Extrusion · Abstand', 'mm'], ['filament_tower_interface_pre_extrusion_length', 'Vor-Extrusion · Länge', 'mm'],
      ['filament_tower_interface_print_temp', 'Übergang · Drucktemperatur', '°C'], ['filament_tower_interface_purge_volume', 'Übergang · Spülvolumen', 'mm³'],
      ['filament_tower_ironing_area', 'Glättfläche', 'mm²'],
    ]],
  ]],
];
// never compare: name, assignment to the printer, internal identifiers
export const SKIP = new Set(['name', 'inherits', 'from', 'version', 'filament_id', 'setting_id', 'filament_settings_id', 'compatible_printers', 'compatible_printers_condition',
  'compatible_prints', 'compatible_prints_condition', 'filament_extruder_variant', 'filament_vendor', 'default_filament_colour', 'filament_colour', 'filament_printable',
  'filament_extruder_compatibility', 'type', 'instantiation', 'include']);
// Bambu names the columns of the multi-values after the extruder variant
export const VARIANT = { 'Direct Drive Standard': 'Standard', 'Direct Drive High Flow': 'High Flow', 'Direct Drive E3D High Flow': 'E3D High Flow',
  'Bowden Standard': 'Bowden', 'Bowden High Flow': 'Bowden HF', 'Direct Drive TPU High Flow': 'TPU HF' };
export const FIELDS = new Map();
// Lookup table key → { tab, group, label, unit, kind } (kind not given: number)
for (const [tab, groups] of TABS) {
  for (const [group, keys] of groups) {
    for (const [key, label, unit, kind] of keys) FIELDS.set(key, { tab, group, label, unit: unit || '', kind: kind || 'num' });
  }
}
