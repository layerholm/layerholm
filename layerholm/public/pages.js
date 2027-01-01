'use strict';
/* Layerholm – shared base of the page files (group 3 in index.html): JSDoc types of the pages
   (e.g. PrinterLive, AmsUnitWithSlots, PrintRow: live state, AMS, prints, projects, settings, power …) and small helpers several pages need.
   Provides: pagesFmtDur, pagesSolidColor, PAGES_UNKNOWN_SPOOL_COLOR, PAGES_ABRASIVE_RE, pagesIsStainless, pagesHotendLabel,
   pagesTimeHhmm, PAGES_NO_BREAK_SPACE, PAGES_INDENT_PX_PER_LEVEL, pagesPagedList, pagesShowPage, pagesWireSearch, pagesWireOnce, pagesNoMatchHtml
   (lists the server delivers page by page: print archive, models, projects, customers).
   Depends on: basics.js (normHex, colorCss, fmtNum). Must load first of the page files (locations.js uses
   PAGES_NO_BREAK_SPACE already while loading).
   Classic script: all top-level names are global (other scripts use them) – do not rename. */
// Prefix: pages – global names of this file are called pages… or PAGES_… (tools/global-names.mjs checks this)

/**
 * running print in the live state (l.print)
 * @typedef {object} LivePrintState
 * @property {boolean} [unsure] the printer used a word the app does not know
 * @property {string} state  RUNNING, PREPARE, PAUSE, FINISH, FAILED, IDLE
 * @property {string} state_label
 * @property {number|null} [percent]
 * @property {number|null} [remaining_min]
 * @property {string} [file]
 * @property {string} [title]  display name (calibration runs translated)
 * @property {string|null} [error]  error number of the pause (XXXX_XXXX)
 * @property {number|null} [layer]
 * @property {number|null} [total_layers]
 * @property {object[]} [color_log]
 * @property {PrintEvent[]} [events]
 */
/**
 * slot as reported by the printer
 * @typedef {object} LiveTray
 * @property {number} slot
 * @property {boolean} empty
 * @property {string} [type]
 * @property {string} [name]
 * @property {string} [color]
 * @property {number|null} [remain]  fill level in % (Bambu RFID)
 * @property {number} [k]
 * @property {string} [rfid]
 * @property {string} [rfid_state]
 */
/**
 * Nozzle as reported by the printer
 * @typedef {object} LiveNozzle
 * @property {number} id  0 = right, 1 = left
 * @property {boolean} active
 * @property {{ams?: number, slot?: number, ext?: boolean}|null} loaded
 * @property {{cur: number|null, tgt?: number}} [temp]
 * @property {LiveHotend|null} [hotend]  installed hotend as reported by the printer (Bambu H2C, device.nozzle)
 */
/**
 * Hotend as reported by the printer (lib/printers/bambu-nozzles.js hotendShort); flow/material inferred from the type code (assumption)
 * @typedef {object} LiveHotend
 * @property {number|null} diameter
 * @property {string|null} type  e.g. HS01
 * @property {string|null} flow  Standard | High Flow
 * @property {string|null} material  stainless steel | hardened steel
 * @property {string|null} sn  serial number (null = nozzle without a chip)
 * @property {string} [entered_name]  without a serial number: name of the hotend entered at this place
 * @property {number|null} runtime_h  print time according to the printer (hours)
 */
/**
 * Slot of the nozzle changer (H2C)
 * @typedef {LiveHotend & { compartment: number, occupied: boolean, at_head: boolean|null }} LiveChangerSlot
 */
/**
 * Assignment of a reported serial number (printer/live known_hotends; id null = not registered; entered = someone entered another
 * hotend by hand while the printer still reports this one, null = none)
 * @typedef {{ id: number|null, name: string|null, tool_slot: number, changer: number, compartment: number|null, entered?: AppHotend|null }} LiveHotendAssignment
 */
/**
 * Live state of a printer from printer/live
 * @typedef {object} PrinterLive
 * @property {boolean} [silent] connected, but the printer sends nothing (Bambu, wrong serial number)
 * @property {boolean} enabled
 * @property {boolean} configured
 * @property {string} status  connected, connecting, off, error, rejected (old data: the German words)
 * @property {string} [error]
 * @property {string|null} [last_msg_at]
 * @property {string} [iface]
 * @property {{id: number, name: string, iface?: string, model?: string, track_switch?: string}} [printer]
 * @property {object[]} ams  AMS units (id, name, trays: LiveTray[], ht, big, extruder, humidity, temp, drying, dry_min, power_w)
 * @property {LiveTray[]} [ext]
 * @property {LiveNozzle[]} [nozzles]
 * @property {LivePrintState|null} [print]
 * @property {string[]} [hms]
 * @property {{code: string, text?: string|null, source?: string|null, url?: string|null}[]} [hms_info]  source: own | bambu | supplement
 * @property {boolean|null} [track_switch]
 * @property {{ok: boolean, w: number|null, on?: boolean|null, error?: string|null}|null} [power]
 * @property {{cur: number|null, tgt?: number}} [bed]
 * @property {{cur: number|null, tgt?: number}} [chamber]
 * @property {LiveChangerSlot[]} [changer]  slots of the nozzle changer (empty without changer)
 * @property {LiveChangerSlot[]} [heads]  print heads of a tool changer (H3C, P3C), compartment = number of the head
 * @property {boolean} [change_running]
 * @property {boolean} [look_only]  set by the browser for the workshop tablet: no buttons for assigning hotends
 * @property {Record<string, LiveHotendAssignment>|null} [known_hotends]  null = hotend detection off
 * @property {{ id: number, name: string, size?: number|null, serial?: string|null }[]} [hotend_questions]  replaced hotends: “where do they go?”
 */
/**
 * Slot of an app unit
 * @typedef {object} AmsSlot
 * @property {number} slot
 * @property {Spool|null} spool
 * @property {number|null} [fed_spool] spool the running print has printed with from this slot, if it prints from another one now
 */
/**
 * AMS unit from /api/ams (with slots)
 * @typedef {object} AmsUnitWithSlots
 * @property {number} id
 * @property {string} name
 * @property {string} type
 * @property {number} slots
 * @property {number|null} [printer_id]
 * @property {string|null} [serial]  serial number of the unit
 * @property {AmsSlot[]} slot_list
 */
/**
 * AMS as reported by the printer, assigned to the app unit (live graphic)
 * @typedef {object} LiveAmsBlock
 * @property {number|string} id
 * @property {string} name
 * @property {LiveTray[]} trays
 * @property {boolean} [ext]
 * @property {boolean} [ht]
 * @property {boolean} [big]
 * @property {number|null} [extruder]
 * @property {AmsUnitWithSlots} [appU]
 * @property {number} [xOff]
 * @property {number} [y0]
 * @property {number} [col]  column in the grid of the simple live graphic (lvLayoutRows)
 * @property {number} [extra]  extra height of the label (K value), from lvLayoutRows
 * @property {number|null} [humidity]
 * @property {number|null} [humidity_level]
 * @property {number|null} [temp]
 * @property {boolean} [drying]
 * @property {number} [dry_min]
 * @property {number|null} [power_w]
 */
/**
 * Result of lvLiveContext()
 * @typedef {object} LiveContext
 * @property {PrinterLive} l
 * @property {LivePrintState|null} p
 * @property {LiveAmsBlock[]} blocks
 * @property {LiveNozzle[]} nozzles
 * @property {boolean} twoNoz
 * @property {boolean} sw
 * @property {function(LiveAmsBlock, LiveTray): (LiveNozzle|undefined)} loadedBy
 * @property {GfxPathGeo} geo
 * @property {GfxAmsFit|null} fit  available space (null = units stacked)
 * @property {boolean|null|undefined} printing
 * @property {boolean} amsSetOn
 */
/**
 * Spool whose remaining weight in the app differs from the state at the printer.
 * @typedef {object} LiveRemainDiff
 * @property {Spool} s
 * @property {number} appG
 * @property {number} prG
 * @property {number} pct
 * @property {AmsUnitWithSlots[]} [units] app units of this printer (printerHtml)
 * @property {string} where
 */
/**
 * Spool with AMS slot for the live graphic (unit, slot, location, current state).
 * @typedef {object} LiveAmsPush
 * @property {Spool} s
 * @property {number|string} ams
 * @property {number} slot
 * @property {string} where
 * @property {string} now
 */
/**
 * collected SVG parts and deviations of the live graphic
 * @typedef {object} LiveGfx
 * @property {string[]} base
 * @property {string[]} hot
 * @property {string[]} spools
 * @property {string[]} texts
 * @property {LiveRemainDiff[]} remainDiffs
 * @property {{t: LiveTray, where: string}[]} rfidNew
 * @property {object[]} trayData
 * @property {LiveAmsPush[]} amsPush
 * @property {number} warnN
 * @property {{id: number, col: string, on: boolean}[]} nozInfo
 * @property {GfxAmsExit[]} exits  exits of the units (collector line to the strand)
 * @property {GfxAmsLoadPath[]} loads  paths of the loaded spools
 */
/**
 * a slot while drawing
 * @typedef {object} LiveTrayDraw
 * @property {LiveAmsBlock} b
 * @property {LiveTray} t
 * @property {number} i
 * @property {number} [x]
 * @property {string} title
 * @property {boolean} narrow
 */
/**
 * Response of printer/rfid
 * @typedef {object} RfidChip
 * @property {string} uuid
 * @property {string} [type]
 * @property {string} [name]
 * @property {string} [color]
 * @property {string} where
 * @property {Spool[]} candidates
 * @property {Spool[]} [others]
 */
/**
 * Entry from printer/list
 * @typedef {object} PrinterListItem
 * @property {boolean} [silent] connected, but the printer sends nothing (Bambu, wrong serial number)
 * @property {number} id
 * @property {string} name
 * @property {string|null} [model]
 * @property {boolean} [main]
 * @property {boolean} configured
 * @property {boolean} connected
 * @property {boolean} [ready] all details for the connection are entered
 * @property {string} [state]
 * @property {number|null} [percent]
 * @property {string} [error] code of the print error the connected printer reports
 * @property {string[]} [messages] codes of the messages the connected printer reports
 * @property {string[]} [control]
 * @property {{reason: string, by: string, at: string}|null} [locked] locked by a person (function „printer_lock“)
 */
/**
 * Build plate (GET plates)
 * @typedef {object} BuildPlate
 * @property {number} id
 * @property {string} name
 * @property {string} [type]
 * @property {string} [surface]
 * @property {string} [size]
 * @property {number} [price]
 * @property {string} [purchase_date]
 * @property {string} [shop]
 * @property {number|null} [printer_id]
 * @property {string|null} [other_printers] further printers it fits (JSON list)
 * @property {string} [color]
 * @property {boolean|number} [is_default]
 * @property {boolean|number} [retired]
 * @property {string} [notes]
 */
/**
 * Usage of a plate (usagestats)
 * @typedef {{ prints: number, hours: number, grams: number, failed: number }} BuildPlateUsage
 */
/**
 * Result of printerViewContext()
 * @typedef {object} PrinterView
 * @property {PrinterLive} l
 * @property {LivePrintState|null} p
 * @property {BuildPlate[]} plates
 * @property {BuildPlate|null} plate
 * @property {LiveNozzle[]} nozzles
 * @property {function(LiveNozzle): (LiveTray|null)} trayOf
 * @property {LiveNozzle} activeZ
 * @property {boolean|null|undefined} printing
 * @property {boolean} two
 * @property {string} plateCol
 * @property {string} objCol
 * @property {number} pct
 * @property {AmsUnitWithSlots[]} [units] app units of this printer (printerHtml)
 */
/**
 * Hotend from /api/hotends
 * @typedef {object} HotendEntry
 * @property {number} id
 * @property {string} name
 * @property {number|null} [size]
 * @property {string} [nozzle_type]
 * @property {string} [flow]
 * @property {string} status  installed, stock …
 * @property {number|null} [printer_id]
 * @property {number|null} [tool_slot]  tool index in the printer, from 0
 * @property {number} [changer]  1 = in the nozzle changer
 * @property {number|null} [slot_compartment]  slot in the changer
 * @property {string|null} [serial]  serial number
 */
/**
 * Entry in the timeline
 * @typedef {object} PrintEvent
 * @property {string} ts
 * @property {string} kind
 * @property {string} title
 * @property {string} [text]
 */
/**
 * Plate of a print file
 * @typedef {object} PrintFilePlate
 * @property {number} index
 * @property {string} name
 * @property {number} duration_s
 * @property {number} weight_g
 * @property {{color: string, type: string, used_g: number, best?: number, candidates: object[], profile?: string, volume_type?: string,
 *   tool?: number|null, tool_name?: string|null}[]} filaments  tool_name = position at the printer (left/right, tool n)
 * @property {number|null} [plate_id]
 * @property {number[]} [hotend_ids]
 * @property {string[]} [hotend_hints]  hints on the hotend suggestion (slot does not match the size/flow of the file)
 * @property {object[]|number} [objects]
 * @property {string} [print_profile]
 */
/**
 * File from /api/printfiles
 * @typedef {object} PrintFile
 * @property {string} name
 * @property {string} mtime
 * @property {PrintFilePlate[]} plates
 * @property {{name: string, date: string}|null} [booked]
 * @property {boolean} [old]
 * @property {string} [error]
 */
/**
 * Job from printer/jobs
 * @typedef {object} PrinterJob
 * @property {number} id
 * @property {string} name
 * @property {string} started_at
 * @property {string} [state]
 * @property {boolean} [running]
 * @property {boolean} [fetching]
 * @property {boolean} [can_fetch] the printer hands out the print file at this moment
 * @property {number|null} [spool_id] the one spool the printer named or that was chosen when sending
 * @property {number|null} [percent]
 * @property {number|null} [duration_s]
 * @property {boolean} [start_exact]
 * @property {number|null} [plate]
 * @property {PrintFilePlate[]} plates
 * @property {string|null} [file_name]
 * @property {string} [file_error]
 * @property {string} [printer_name]
 * @property {number|null} [printer_id]
 * @property {number|null} [energy_wh]
 * @property {PrintEvent[]} [events]
 * @property {PrinterJobReason[]} [auto_reasons] why not booked automatically (most important first)
 * @property {number|null} [parts_count] parts on the plate, once one was left out
 * @property {number|null} [parts_skipped] parts left out on the printer
 */
/**
 * Reason why a job was not booked automatically (lib/printing/print-auto-booking.js BookingReason)
 * @typedef {object} PrinterJobReason
 * @property {string} code off | offline | ended | file | no_filament | no_spool | uncertain | quantity | resolved | unknown
 * @property {string} text
 * @property {string} [link] jump target (e.g. AMS slots or a setting)
 * @property {string} [button] label of the jump button
 * @property {string|null} [color] color of the filament
 */
/**
 * Filament row in the form
 * @typedef {object} PrintFormItem
 * @property {number|string} spool_id
 * @property {number|string} grams
 * @property {object|null} f  filament from the file
 * @property {string} ppk
 */
/**
 * Small part per print
 * @typedef {object} PrintFormPart
 * @property {number} part_id
 * @property {number} qty
 */
/**
 * Form values of “record print”
 * @typedef {object} PrintFormValues
 * @property {number|null} printer_id
 * @property {string} name
 * @property {string} date
 * @property {number} duration_s
 * @property {number|null} plate_id
 * @property {number[]} hotend_ids
 * @property {string} project_id
 * @property {string} new_project
 * @property {string} notes
 * @property {PrintFormItem[]} items
 * @property {string} result
 * @property {string} reason
 * @property {boolean} sale
 * @property {string} mark '' = a normal print
 * @property {PrintFormPart[]} [parts]
 * @property {PrintFormPart[]} [partsAuto]
 */
/**
 * Result of pfCollect()
 * @typedef {object} PrintFormCollected
 * @property {number|null} [printer_id] printer of the job or chosen
 * @property {number} duration_s
 * @property {{spool_id: number|null, grams: number|null, price_per_kg: number|null}[]} items
 * @property {number|null} job_id
 * @property {string} name
 * @property {PrintFormPart[]} [parts]
 * @property {number|null} planned_s
 */
/**
 * Response of prints/preview
 * @typedef {object} PrintCost
 * @property {number} total
 * @property {number} material
 * @property {number} depreciation
 * @property {number} consumables
 * @property {number} power
 * @property {number} [parts]
 * @property {number} [markup]
 * @property {number} hours
 * @property {number|null} [energy_wh]
 * @property {{grams: number}[]} items
 * @property {{part_id: number, qty: number, name: string}[]} part_items
 * @property {object} rates
 * @property {string} [settings_note]  unreadable stored numbers that count as their default
 * @property {number} [power_price]  EUR per kWh of the print (only with a tariff)
 * @property {string} [power_price_basis]  base or time
 */
/**
 * Print from /api/prints (fields of the prints page)
 * @typedef {object} PrintRow
 * @property {number} id
 * @property {number[]} [hotend_ids] assigned hotends
 * @property {string} name
 * @property {string} date
 * @property {number} duration_s
 * @property {number} grams
 * @property {number} cost_total
 * @property {boolean|number} success
 * @property {number} [unrated] 1 = outcome still open
 * @property {number} [end_unseen] 1 = the app did not see how this print ended
 * @property {boolean|number} [flawed]
 * @property {number} [waste_pct]
 * @property {number} [review]  1 = rate, 2 = running
 * @property {string|null} [mark] 'test' or 'aborted': outside every rate
 * @property {string|null} [fail_reason]
 * @property {number|null} [rating] stars 1 to 5 (empty = not rated)
 * @property {number|null} [parts_ok]
 * @property {number|null} [parts_total]
 * @property {boolean|number} [photo]
 * @property {boolean|number} [thumb]
 * @property {boolean|number} [timelapse]
 * @property {{id: number, spool_id: number, label?: string, grams: number, cost: number, color?: string, color_hex?: string, more_colors?: string}[]} items
 * @property {number|null} [project_id]
 * @property {string} [project_name]
 * @property {number|null} [plate_id]
 * @property {string} [plate_name]
 * @property {number|null} [printer_id]
 * @property {string|null} [printer_name]  name of the printer (the history shows it from two printers on)
 * @property {boolean|number} [sale]
 * @property {number} [sale_price]
 * @property {number} [margin_pct]
 * @property {string} [notes]
 * @property {string} [person]
 * @property {number} [cost_material]  cost breakdown (€) from prints/<id>
 * @property {number} [cost_depreciation]
 * @property {number} [cost_consumables]
 * @property {number} [cost_power]
 * @property {number} [cost_parts]  small parts
 * @property {number} [cost_markup]  failed-print surcharge
 * @property {number|null} [energy_wh]  measured power (Wh)
 */
/**
 * Project group from prints/stats
 * @typedef {object} PrintGroup
 * @property {number|null} project_id
 * @property {string} [project_name]
 * @property {number} n
 * @property {number} duration_s
 * @property {number} grams
 * @property {number} bad
 * @property {number} [unrated] prints not rated yet, outcome open
 * @property {number} cost
 * @property {string} first
 * @property {string} last
 */
/**
 * Response of prints/stats
 * @typedef {object} PrintStats
 * @property {number} count
 * @property {number} ok
 * @property {number} bad
 * @property {number} [unrated]
 * @property {number} [marked] test prints and prints aborted on purpose
 * @property {number} nograms prints without a gram that are still to be completed
 * @property {number} hours
 * @property {number} cost
 * @property {PrintGroup[]} groups
 * @property {{ id: number|null, name: string|null, n: number }[]} [printers] printers that were printed on (unfiltered; id null = no printer)
 */
/**
 * Response of projectquote
 * @typedef {object} QuoteBase
 * @property {{count: number, cost: number, grams: number, hours: number}} printed
 * @property {{count: number, cost: number, grams: number, hours: number}} planned
 * @property {{cost: number, planned: number}} [stock] finished pieces taken or reserved for the project
 * @property {{margin_pct: number, hourly_rate: number, vat_pct: number}} defaults
 * @property {{printer?: string|null, power_note?: string}} rates printer the estimate was calculated with, only if another one would give another figure
 */
/**
 * Result of projectQuoteCalculate()
 * @typedef {object} QuoteCalc
 * @property {boolean} usePrinted
 * @property {number} stock finished pieces from the stock (€)
 * @property {number} base
 * @property {number} qty
 * @property {number} margin
 * @property {number} rate
 * @property {number} hours
 * @property {number} extra
 * @property {number} vat
 * @property {number} step
 * @property {number} labor
 * @property {number} self
 * @property {number} net
 * @property {number} gross
 * @property {number} piece
 * @property {number} total
 * @property {ChnlResult} ext packaging, fees of the sales channel and total price (sales-channels.js)
 * @property {string} who
 */
/**
 * planned print of a project (GET planned)
 * @typedef {object} PlannedItem
 * @property {number} id
 * @property {string} name
 * @property {number} qty
 * @property {boolean|number} done
 * @property {number} [printed]  pieces already printed
 * @property {number} [total]  open and ticked off pieces (parts list)
 * @property {number} [ready]  pieces done of the total
 * @property {{ type: string, color: string, used_g: number }[]} filaments
 * @property {number} [duration_s]
 */
/**
 * Filament demand per type for open plans
 * @typedef {object} PlannedNeed
 * @property {string} label
 * @property {string} manufacturer
 * @property {string} material
 * @property {string} color
 * @property {string} [color_hex]
 * @property {string} [more_colors]
 * @property {number} need_g
 * @property {number} have_g
 * @property {number} missing_g
 * @property {string[]} [unknown_rest] rolls of this kind with unknown rest, if the weighed ones are not enough
 * @property {string[]} [no_code] spools of this material that have no colour code and no known colour name
 * @property {boolean} known  matching type in stock
 */
/**
 * running stocktaking (store „inventur“)
 * @typedef {object} StocktakeState
 * @property {string} loc  storage location or INV_NO_LOCATION
 * @property {number} [loc_id] number of the location, so the stocktaking follows a new name
 * @property {number[]} expected  spool IDs
 * @property {number[]} found
 * @property {string} date
 * @property {{ moved?: number[], weighed?: number[], booked?: number[] }} [saved] spools saved already during this run
 */
/**
 * Working state of the stocktaking (count list, spools by number, saving, location check).
 * @typedef {object} StocktakeContext
 * @property {StocktakeState} inv
 * @property {Map<number, Spool>} byId
 * @property {function(): void} save
 * @property {function(): boolean} isNone  stocktaking “without location”
 * @property {function(Spool): boolean} atLoc
 * @property {Map<string, number>} [places]  numbers of the locations offered in the reconciliation
 * @property {boolean} [toField]  the next redraw puts the cursor into the number field (after opening, typing, scanning)
 */
/**
 * Type (e.g. from scanSortForCode)
 * @typedef {{ manufacturer: string, material: string, color: string }} VarietyKey
 */
/**
 * Spool with the additional fields of the stock list.
 * @typedef {Spool & { kind: string, missing_since?: string, emptied_at?: string, is_sample?: number, notes?: string, price?: number, purchase_date?: string }}
 * StocktakeMissingSpool entry from inventur/missing
 */
/**
 * Result of printer/discover
 * @typedef {object} FoundPrinter
 * @property {string} ip
 * @property {string} [iface]
 * @property {string} [name]
 * @property {string} [model]
 * @property {string} [model_code]
 * @property {string} [serial]
 * @property {number} [printer_id]  already registered
 * @property {string} [hint]
 */
/**
 * Printer with connection data
 * @typedef {Printer & { iface?: string, model?: string, ip?: string, serial?: string, login?: string, code_set?: boolean,
 *   live?: boolean, fetch?: boolean, track_switch?: string, camera_url?: string, lifetime_hours?: number }} PrinterConfig
 */
/**
 * Settings (GET settings), only the fields used here
 * @typedef {object} SettingsView
 * @property {number} [power_price]
 * @property {string} [qr_base]
 * @property {Object<string, string>} [quiet_hours]
 * @property {string} [pv_window]
 * @property {number} [backup_keep_days]
 * @property {boolean} [fritz_pass_set]
 * @property {boolean} [ha_token_set]
 * @property {number|string} [consumables_default_per_h]  numbers arrive as JSON numbers, older values possibly as text
 * @property {number|string} [consumables_min_hours]
 * @property {number|string} [failure_markup_pct]
 * @property {number|string} [default_margin_pct]
 * @property {number|string} [quote_hourly_rate]
 * @property {number|string} [quote_vat_pct]
 * @property {string} [hygroscopic]  material list, comma-separated
 * @property {number|string} [drying_weeks]
 * @property {number|string} [ams_hum_max]
 * @property {string} [multicolor_name] name of the multicolour unit: auto | ams | cfs | neutral
 * @property {number|string} [shelf_days]
 * @property {string} [hot_dry_materials]
 * @property {number|string} [price_check_enabled]  1/0
 * @property {number|string} [price_check_hours]
 * @property {number|string} [default_shipping]
 * @property {number|string} [price_ki]  1/0
 * @property {number|string} [order_lead_days]  lead time of the order suggestion in days
 * @property {string} [shop_lead_days]  delivery time per shop, one line “shop: days”
 * @property {number|string} [auto_book]  1/0
 * @property {number|string} [printer_snapshot]  1/0
 * @property {number|string} [rfid_autocreate]  1/0
 * @property {number|string} [camera_gate]  1/0
 * @property {number|string} [camera_gap_s]  seconds
 * @property {number|string} [timelapse_interval]  seconds
 * @property {number|string} [timelapse_keep_days]
 */
/**
 * notify/config
 * @typedef {object} NotifyConfig
 * @property {string} channel  off, ntfy, telegram, email
 * @property {string} ntfy_topic
 * @property {string} ntfy_server
 * @property {string} [email_to]
 * @property {boolean} [email_extra] notifications additionally by e-mail
 * @property {boolean} [mail_server] a mail server is set up (feature "email")
 * @property {string|null} [mail_error] why the last additional mail failed
 * @property {boolean} [tg_token_set]
 * @property {string} [tg_chat]
 * @property {string} [tg_name]
 * @property {string} [tg_group]
 * @property {string} [tg_group_name]
 * @property {string[]} [tg_group_types]
 * @property {{ title: string, chat: string, at: string }|null} [tg_group_pending]
 * @property {Object<string, string>} type_labels
 * @property {Object<string, boolean>} types
 * @property {boolean} [safety_reach] a safety message would reach somebody
 * @property {number} low_g
 * @property {string} [app_url]
 * @property {number} [cool_c]
 * @property {number|string} [quiet_from]
 * @property {number|string} [quiet_to]
 * @property {string} [last_error]
 */
/**
 * one socket
 * @typedef {{ ip: string, ch: number, w: number, on: boolean, role?: string }} PowerOutlet
 */
/**
 * power/config or power/scan
 * @typedef {object} PowerConfig
 * @property {string[]} strips
 * @property {Object<string, string>} [map]
 * @property {PowerOutlet[]} outlets
 * @property {{ ip: string, error: string }[]} errors
 * @property {Object<string, string>} [macs]
 * @property {string[]} [relays_ok] Tasmota devices whose relay question is answered
 * @property {string[]} [drying]
 * @property {{ role: string, name: string }[]} [printers]
 * @property {boolean} [ask] the app does not know whose outlet one is
 * @property {Error} [failed] loading did not work: the form must not be saved
 * @property {{ from: string, to: string }[]} [moved]
 */
/**
 * media: media package (photos and clips only)
 * @typedef {{ name: string, mtime: string, size: number, pre?: boolean, media?: boolean, encrypted?: boolean, plaintext?: boolean }} BackupFile
 */
/**
 * Result of the last backup check.
 * @typedef {{ at?: string, ok?: boolean, file?: string, counts?: { spools?: number, prints?: number }, replaced?: string, problems?: string[] }} BackupCheck
 */
/**
 * QR slot label (labels/codes)
 * @typedef {{ code: string, location?: string|null, mount?: string }} LabelCode
 */
/**
 * everything for the settings page (settingsLoadData)
 * @typedef {object} SettingsPageData
 * @property {SettingsView} st
 * @property {PrinterConfig[]} printers
 * @property {CostRates} rates
 * @property {AmsUnit[]} units
 * @property {AppHotend[]} hotends
 * @property {BackupFile[]} backups
 * @property {BackupFile[]} pre
 * @property {object} prn
 * @property {NotifyConfig} nf
 * @property {LabelCode[]} qrCodes
 * @property {WbPart[]} [parts] small parts (assignment to locations for accessories and spare parts)
 * @property {PowerConfig} pw
 */
/**
 * Entry in the trash.
 * @typedef {{ id: number, label: string, kind: string, kind_label: string, created_at: string, counts?: Object<string, number>, credited?: boolean }} TrashEntry
 */
/**
 * [link, icon, title, subtitle, routes]
 * @typedef {[string, string, string, string, string[]]} MenuTile
 */
/**
 * Price/availability hint: an entry of the shopping list (same fields as /api/shopping)
 * @typedef {AppShopItem} AlertDeal
 */
/**
 * Storage low/full in the start dialog (admin only, lib/db/storage.js createStorageHint).
 * @typedef {{ level: 'low'|'full', free_mb: number, warn_mb: number, min_mb: number }} StorageHint
 */
/**
 * Hints at start (storage, good prices, available again, warranty expires).
 * @typedef {{ deals: AlertDeal[], back_in_stock: AlertDeal[], warranties: { id: number, description: string, warranty_until: string, order_no?: string }[],
 *   lent_still?: { id: number, label: string, where: string }[], storage?: StorageHint|null }} StartupAlerts
 */
/**
 * Wh per day or month
 * @typedef {{ date?: string, month?: string, print: number, idle: number, ams: number, eur?: number, grid?: number }} PowerDay
 */
/**
 * power/stats
 * @typedef {object} PowerStats
 * @property {number} price
 * @property {{ mode: string, price_now: number, source: string }|null} [tariff] price by time or from Home Assistant
 * @property {{ label: string, where: string, w: number|null, wh: number|null, measured?: boolean }[]} meters
 * @property {PowerDay[]} daily
 * @property {PowerDay[]} monthly
 * @property {string|null} since
 * @property {{ feed_in: number }|null} [pv]
 * @property {{ n: number, wh: number, eur: number }} prints
 */
/**
 * Number formats of the power page.
 * @typedef {{ kwh: function(number): string, eur: function(number): string }} PowerFormatters
 */
/**
 * Duration in seconds as hours and minutes.
 * @param {number} seconds
 * @returns {string} e.g. “2 h 05 min”, below one hour “12 min”
 */
const pagesFmtDur = (seconds) => {
  const minutes = Math.round((seconds || 0) / 60);
  // no-break spaces: a figure never stands on another line than its unit
  return minutes < PAGES_MIN_PER_H ? `${minutes}\u00a0min` : `${Math.floor(minutes / 60)}\u00a0h\u00a0${String(minutes % 60).padStart(2, '0')}\u00a0min`;
};
/** A remainder of the print costs below this is rounding of the parts. */
const PAGES_ROUNDING_EUR = 0.1;
/** Parts of the print costs: key in the server answer → name. */
const PAGES_COST_PARTS = [['material', 'Filament'], ['power', 'Strom'], ['depreciation', 'Anteil Druckerpreis'], ['consumables', 'Verbrauchsmaterial'],
  ['parts', 'Kleinteile'], ['markup', 'Fehldruck-Aufschlag']];
/**
 * The parts that add up to the print costs: filament and power always, the others only if there are any. What the parts do not explain
 * (imported prints carry their own total) is listed as „Sonstiges“, a few cents as „Rundung“.
 * @param {any} r totals with cost, material, power, depreciation, consumables, parts, markup
 * @returns {Array<[string, number]>} name and euros
 */
function pagesCostParts(r) {
  const parts = /** @type {Array<[string, number]>} */ (PAGES_COST_PARTS.map(([key, name]) => [name, Number(r[key]) || 0])
    .filter(([name, eur]) => eur !== 0 || name === 'Filament' || name === 'Strom'));
  const rest = Math.round(((Number(r.cost) || 0) - parts.reduce((sum, [, eur]) => sum + eur, 0)) * 100) / 100;
  return rest === 0 ? parts : [...parts, [Math.abs(rest) < PAGES_ROUNDING_EUR ? 'Rundung' : 'Sonstiges', rest]];
}
/** Print time given in hours, written like every duration. @param {number} hours @param {boolean} [tile] big number of a tile: no minutes from 100 hours on @returns {string} */
const pagesFmtHours = (hours, tile = false) => (tile && hours >= PAGES_TILE_HOURS ? `${fmtNum(hours, 0)}\u00a0h` : pagesFmtDur(hours * PAGES_S_PER_H));
const PAGES_TILE_HOURS = 100;
const PAGES_S_PER_H = 3600, PAGES_MIN_PER_H = 60;
const PAGES_UNKNOWN_SPOOL_COLOR = '#c9ced3';
/**
 * Opaque colour of a spool: hex value, otherwise from the colour name, otherwise grey.
 * @param {{ color?: string, color_hex?: string }|null} s spool or booked item
 * @returns {string} #rrggbb
 */
const pagesSolidColor = (s) => {
  if (s && normHex(s.color_hex)) return normHex(s.color_hex);
  const c = colorCss(s && s.color);
  return /^#[0-9a-f]{6}$/i.test(c) ? c : PAGES_UNKNOWN_SPOOL_COLOR;
};
// Filaments that wear down a stainless-steel nozzle quickly (carbon/glass fibre, glow, metal, marble)
const PAGES_ABRASIVE_RE = /(^|[\s-])(CF|GF)(\s|$|-)|carbon|glas|glow|metal|marmor|marble/i;
/** Does the hotend have a stainless-steel nozzle (wears down quickly with abrasive filament)? @param {HotendEntry} h @returns {boolean} */
const pagesIsStainless = (h) => /stainless|edelstahl/i.test(h.nozzle_type || '');
/** Short name of a hotend, e.g. “Bambu 0.40 mm hardened HF” @param {HotendEntry} h @returns {string} */
const pagesHotendLabel = (h) => {
  const size = h.size != null ? fmtNum(h.size, 2) + ' mm' : '';
  const nozzle = /hard/i.test(h.nozzle_type || '') ? 'gehärtet' : pagesIsStainless(h) ? 'Edelstahl' : (h.nozzle_type || '');
  const flow = /high/i.test(h.flow || '') ? 'HF' : '';
  return `${h.name} ${size} ${nozzle} ${flow}`.replace(/\s+/g, ' ').trim();
};

/**
 * Time “HH:MM” from an ISO time.
 * @param {string} iso ISO time
 * @returns {string}
 */
const pagesTimeHhmm = (iso) => new Date(iso).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
// Indent sub-locations in selection lists with non-breaking spaces (<option> collapses normal spaces)
const PAGES_NO_BREAK_SPACE = String.fromCharCode(0xa0);
const PAGES_INDENT_PX_PER_LEVEL = 18; // indentation of sub-locations in lists

/* ================= Lists the server delivers page by page ================= */
// Print archive, model history, projects and customers grow large over years of data: the server delivers one page { items, total } via ?limit
// and does search and sorting itself. The “load more” button appends the next page.
const PAGES_PAGE_SIZE = 100;
// wait with searching until typing has paused for a while (not to the server on every letter)
const PAGES_SEARCH_DELAY_MS = 300;
/**
 * Settings of a list loaded page by page.
 * @typedef {object} PagedPageOptions
 * @property {string} path  API path without the search part, e.g. 'archive'
 * @property {() => Record<string, string>} params  search/filter/sorting (without limit/offset)
 * @property {HTMLElement} box  the rows go here
 * @property {HTMLButtonElement} more  “load more” button
 * @property {(item: any, index: number) => string} row  HTML of a row; index = position among all loaded entries
 * @property {(box: HTMLElement, items: any[]) => void} wire  connect the buttons of the (new) rows – with pagesWireOnce
 * @property {string} [empty]  text when there is nothing
 * @property {(query: Record<string, string>) => string} [emptyHtml]  instead of empty and the text of noMatch: a hint with links how to start
 * @property {PagedNoMatch} [noMatch]  lists with a search or filter: what an empty result says instead
 * @property {string} noun  plural noun for the button (e.g. the word for models)
 * @property {(total: number) => void} [onTotal]  total count after each load (e.g. for the header row)
 */
/**
 * An empty result of a search or filter.
 * @typedef {object} PagedNoMatch
 * @property {string} text  says that nothing matches
 * @property {(query: Record<string, string>) => unknown} active  truthy if the query narrows the list
 * @property {() => void} reset  clear search and filters (the list reloads afterwards)
 */
/**
 * State of a list loaded page by page.
 * @typedef {object} PagedPageList
 * @property {() => Promise<void>} reload  new session, load from page 1
 * @property {() => void} invalidate  announce a new session (locks “load more” until the next reload)
 * @property {{ items: any[], total: number, seq: number, query: Record<string, string> }} state
 */
/**
 * List with a “load more” button over a page-by-page server list. Every new query (search, filter, sorting) starts
 * a new session: reload() starts from the beginning, invalidate() locks “load more” already while typing. “Load more”
 * always belongs to the current session (same search values, offset from its rows); outdated answers are discarded.
 * @param {PagedPageOptions} opts
 * @returns {PagedPageList}
 */
function pagesPagedList(opts) {
  const state = { items: [], total: 0, seq: 0, query: opts.params() };
  /** new session: discard older answers, lock “load more” @returns {number} */
  const invalidate = () => { opts.more.disabled = true; return ++state.seq; };
  /** Reload the first page (new search). */
  const reload = async () => {
    const seq = invalidate(); // if typing continues, the newest search wins
    state.query = opts.params();
    const page = await pagesFetchPage(opts, state, 0);
    if (seq === state.seq) pagesShowPage(opts, state, page, false, reload);
  };
  /** Append the next page. */
  const more = async () => {
    if (opts.more.disabled) return; // a page or a new query is already running
    const seq = state.seq;
    opts.more.disabled = true;
    try {
      const page = await pagesFetchPage(opts, state, state.items.length);
      if (seq === state.seq) pagesShowPage(opts, state, page, true);
    } finally { if (seq === state.seq) opts.more.disabled = false; }
  };
  opts.more.addEventListener('click', () => { more().catch(fail); });
  return { reload, invalidate: () => { invalidate(); }, state };
}
/** What an empty list says: nothing there, or nothing that matches. @param {PagedPageOptions} opts @param {Record<string, string>} query @returns {string} */
const pagesEmptyHtml = (opts, query) => (opts.noMatch?.active(query) ? pagesNoMatchHtml(opts.noMatch.text) : `<div class="empty">${esc(opts.empty)}</div>`);
/** The words typed into a search field, kept for this tab across a reload of the page. @param {string} key @returns {string} */
const pagesTyped = (key) => sessionStorage.getItem(key) || '';
/** Remember what was typed. @param {string} key @param {string} value @returns {void} */
const pagesTypedSet = (key, value) => sessionStorage.setItem(key, value);
/**
 * Draw a page again without taking the cursor out of its search field.
 * @param {() => void} draw
 * @returns {void}
 */
function pagesKeepTyping(draw) {
  const field = /** @type {HTMLInputElement|null} */ (document.activeElement);
  const id = field?.type === 'search' ? field.id : '', from = id ? field.selectionStart : 0, to = id ? field.selectionEnd : 0;
  draw();
  const now = id ? /** @type {HTMLInputElement|null} */ (document.getElementById(id)) : null;
  now?.focus({ preventScroll: true });
  now?.setSelectionRange(from, to);
}
/** Empty result of a search or filter, with the way back. @param {string} text @returns {string} HTML */
const pagesNoMatchHtml = (text) => `<div class="empty">${esc(text)}<br>` +
  '<button type="button" class="btn sm" data-resetfilter data-css="margin-top:8px">Filter zurücksetzen</button></div>';
/** The way back inside a list box. @param {HTMLElement} box @param {() => void} reset @param {() => Promise<void>} reload @returns {void} */
function pagesWireReset(box, reset, reload) {
  box.querySelector('[data-resetfilter]')?.addEventListener('click', () => { reset(); reload().catch(fail); });
}
/**
 * Empty list: with a filter "nothing found" and the way back, without one what belongs here and how to start.
 * @param {boolean} filtered a search or filter is set
 * @param {string} start HTML for the list without any entry
 * @returns {string} HTML
 */
const pagesStartHtml = (filtered, start) => (filtered ? pagesNoMatchHtml('Nichts gefunden.') : `<div class="empty">${start}</div>`);
/**
 * Fetch one page from offset with the search values of the current session.
 * @param {PagedPageOptions} opts
 * @param {{ query: Record<string, string> }} state
 * @param {number} offset
 * @returns {Promise<{ items: any[], total: number }>}
 */
function pagesFetchPage(opts, state, offset) {
  return api('GET', `${opts.path}?${new URLSearchParams({ ...state.query, limit: String(PAGES_PAGE_SIZE), offset: String(offset) })}`);
}
/**
 * Show a loaded page (replaces or appends) and release “load more” again.
 * @param {PagedPageOptions} opts
 * @param {{ items: any[], total: number, query?: Record<string, string> }} state
 * @param {{ items: any[], total: number }} page
 * @param {boolean} append
 * @param {() => Promise<void>} [reload] first page: loads the list again after the filter was reset
 * @returns {void}
 */
function pagesShowPage(opts, state, page, append, reload) {
  const offset = append ? state.items.length : 0;
  state.items = append ? state.items.concat(page.items) : page.items;
  state.total = page.total;
  const html = page.items.map((it, i) => opts.row(it, offset + i)).join('');
  /** What an empty first page shows. @returns {string} */
  const none = () => (opts.emptyHtml || ((query) => pagesEmptyHtml(opts, query)))(state.query || {});
  if (append) opts.box.insertAdjacentHTML('beforeend', html); else opts.box.innerHTML = html || none();
  opts.more.hidden = state.items.length >= state.total;
  opts.more.disabled = false;
  opts.more.textContent = `Weitere ${opts.noun} laden (${state.items.length} von ${state.total})`;
  opts.wire(opts.box, state.items);
  if (opts.noMatch && reload) pagesWireReset(opts.box, opts.noMatch.reset, reload);
  if (opts.onTotal) opts.onTotal(state.total);
}
/**
 * Search field of a paged list: new session immediately (locks “load more”), after a short typing pause load from page 1.
 * @param {HTMLInputElement} input
 * @param {(value: string) => void} remember  remember the search term
 * @param {PagedPageList} list
 * @returns {void}
 */
function pagesWireSearch(input, remember, list) {
  let timer = 0;
  input.addEventListener('input', () => {
    remember(input.value);
    list.invalidate();
    clearTimeout(timer);
    timer = setTimeout(() => { list.reload().catch(fail); }, PAGES_SEARCH_DELAY_MS);
  });
}
/**
 * Connects only elements that are not connected yet (after “load more”, rows are added).
 * @param {ParentNode} root
 * @param {string} selector
 * @param {(el: HTMLElement) => void} fn
 * @returns {void}
 */
function pagesWireOnce(root, selector, fn) {
  /** @type {HTMLElement[]} */ ([...root.querySelectorAll(selector)]).forEach((el) => {
    if (el.dataset.wired) return;
    el.dataset.wired = '1';
    fn(el);
  });
}

/* ---------- Long lists that are loaded in one piece: first rows at once, the rest in later tasks ---------- */
const PAGES_PIECES_FROM = 150, PAGES_FIRST_ROWS = 40, PAGES_PIECE_ROWS = 200;
let pagesDrawnHash = '';
window.addEventListener('hashchange', pagesForgetDrawn);
/** A page opened anew starts at the top, also when the address was drawn before. @returns {void} */
function pagesForgetDrawn() { pagesDrawnHash = ''; }
/**
 * Is the same page drawn again while the user is further down? Call before replacing the content: reading the sizes afterwards lays out the
 * still empty page and jumps to the top.
 * @returns {boolean}
 */
function pagesKeepScroll() {
  const same = pagesDrawnHash === location.hash;
  pagesDrawnHash = location.hash;
  return same && window.scrollY > window.innerHeight;
}
/**
 * What the wire functions get as their root: it finds only the rows just added, so no row gets its listeners twice.
 * @param {HTMLElement} box
 * @param {Element[]} added
 * @returns {any}
 */
function pagesPieceScope(box, added) {
  /** Matching elements among the added rows and inside them. */
  const all = (/** @type {string} */ s) => added.flatMap((el) => [...(el.matches(s) ? [el] : []), ...el.querySelectorAll(s)]);
  return { isConnected: box.isConnected, querySelector: (/** @type {string} */ s) => box.querySelector(s), querySelectorAll: all };
}
/**
 * Draw the next rows in front of their mark <template data-rows="…">; a finished mark is removed.
 * @param {PagesPieces} job
 * @param {number} count
 * @returns {void}
 */
function pagesDrawPiece(job, count) {
  const added = [];
  while (count > 0 && job.marks.length) {
    const mark = job.marks[0], rows = job.lists.get(mark.dataset.rows) || [];
    const part = rows.slice(job.at, job.at + count), piece = document.createElement('div');
    piece.innerHTML = part.map(job.row).join('');
    added.push(...piece.children);
    mark.before(...piece.childNodes);
    count -= part.length; job.at += part.length;
    if (job.at >= rows.length) { mark.remove(); job.marks.shift(); job.at = 0; }
  }
  job.wire(pagesPieceScope(job.box, added));
}
/**
 * @typedef {{ box: HTMLElement, lists: Map<string, any[]>, row: (r: any) => string, wire: (scope: any) => void,
 *   marks: HTMLTemplateElement[], at: number }} PagesPieces
 */
/**
 * Fill the marks in box with their rows. A short list is drawn at once; a long one (thousands of rows take seconds on a phone) shows the first
 * screenful and adds the rest in later tasks. Redrawn further down, everything is drawn at once, so the position stays.
 * @param {Omit<PagesPieces, 'marks'|'at'>} list
 * @param {boolean} deep result of pagesKeepScroll
 * @returns {void}
 */
function pagesDrawRows(list, deep) {
  const job = { ...list, marks: /** @type {HTMLTemplateElement[]} */ ($$('template[data-rows]', list.box)), at: 0 };
  const total = [...list.lists.values()].reduce((s, rows) => s + rows.length, 0);
  pagesDrawPiece(job, total > PAGES_PIECES_FROM && !deep ? PAGES_FIRST_ROWS : total);
  /** Next piece, until done or the page was drawn anew. */
  const next = () => {
    if (!job.marks.length || !job.marks[0].isConnected) return;
    pagesDrawPiece(job, PAGES_PIECE_ROWS);
    setTimeout(next, 0);
  };
  setTimeout(next, 0);
}
