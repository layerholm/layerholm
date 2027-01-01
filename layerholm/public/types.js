'use strict';
/*
 * Layerholm – shared record types (JSDoc only, no executable code).
 * The @typedefs apply to all scripts in public/ (shared global namespace), so they live in ONE place
 * and this file loads first after early.js. They describe the responses of the server API (/api/…).
 */
// Prefix: none – base names without prefix (exception in tools/global-names.mjs, the files-without-prefix list)

/** What a change did to a spool, for "Rückgängig" (lib/inventory/spool-undo.js). @typedef {{ id: number, was: object, now: object }} SpoolChange */

/**
 * Spool from /api/spools (only the fields often used here)
 * @typedef {object} Spool
 * @property {number} id
 * @property {string} manufacturer
 * @property {string} material
 * @property {string} [color]
 * @property {string} [color_hex]
 * @property {string} [more_colors]  up to two further colors, comma-separated
 * @property {'new'|'opened'|'empty'} status
 * @property {number} [weight_g]     filament of a full spool (g)
 * @property {number|null} [heavier_from] remainder before a much heavier weighing of the scale
 * @property {number|null} [weigh_g] grams no longer booked (empty according to the app, printer kept pulling) → „bitte wiegen“
 * @property {string|null} [missing_prev] "status|remaining weight|airtight since" (the last only if packed) before "used up"
 * @property {string|null} [missing_at]
 * @property {boolean} [takeBack] only in the app: saving the remainder brings a used-up spool back
 * @property {number|null} [remaining_g]  remaining weight without spool (g)
 * @property {string} [location]
 * @property {number|null} [bin]  compartment at the place (bins.js: only counts while bin_place matches)
 * @property {number|null} [bin_place]  number of the place the compartment belongs to
 * @property {number|null} [ams_unit_id]
 * @property {number|null} [cap_no]  number of the QR lid
 * @property {number} [price]  purchase price (€)
 * @property {number|null} [list_price]  list price (€) if bought at a discount
 * @property {string|null} [purchase_date]  ISO date
 * @property {string|null} [shop]
 * @property {string|null} [notes]
 * @property {string|null} [lot]  batch from the label
 * @property {string|null} [opened_at]  ISO date
 * @property {string|null} [emptied_at]  ISO date
 * @property {string|null} [dried_at]  ISO date of the last drying
 * @property {number} [sealed]  1 = still shrink-wrapped
 * @property {string|null} [unpacked_at]  ISO date
 * @property {string|null} [airtight_since]  ISO date: stored airtight since when
 * @property {number} [airtight_days]  days spent airtight so far
 * @property {string|null} [airtight_base]  ISO date from which airtight_days counts
 * @property {number} [is_sample]  1 = sample
 * @property {number} [refill]  1 = refill spool without a reel
 * @property {number|null} [reel_id] sample or refill: variety of the empty spool it is on, 0 = none, null = not asked
 * @property {number|string|null} [tare_g]  own empty-spool weight (g); in the form also '' (= manufacturer value)
 * @property {string|null} [lent_to]  lent to
 * @property {string|null} [lent_until]  ISO date
 * @property {string|null} [prev_location]  storage location before loading into the AMS
 * @property {number|null} [ams_slot]
 * @property {string|null} [rfid]  linked Bambu chip
 * @property {object|string|null} [extra]  own custom fields (JSON, see extra-fields.js)
 * @property {number} [here]  only in the chip assignment: 0 = according to the app it sits in this slot
 * @property {number|null} [custom_kind]  id of an own kind („Nur für“)
 */
/*
 * Shared record types for all scripts in public/ (JSDoc applies across files, so they are defined only here).
 */
/**
 * Printer from /api/printers or /api/printer/list
 * @typedef {object} Printer
 * @property {number} id
 * @property {string} name
 * @property {number} [price]
 * @property {number} [power_w]
 * @property {number} [active]  1 = in operation
 * @property {string} [model]
 * @property {{reason: string, by: string, at: string}|null} [locked]  lock with reason and name (only printer/list, function printer_lock)
 * @property {{ index: number, name: string, compartments: number }[]} [tools]  tool positions (only printer/list, lib/printers/hotend-slot.js)
 */
/**
 * AMS/feeder from /api/ams or /api/ams_units
 * @typedef {object} AmsUnit
 * @property {number} id
 * @property {string} name
 * @property {string} type
 * @property {number} slots
 * @property {number|null} [printer_id]
 * @property {string|null} [serial]  serial number of the unit
 */
/**
 * Storage location from state.locations
 * @typedef {object} StorageLocation
 * @property {number} id
 * @property {string} name
 * @property {number|null} [capacity]
 * @property {number|null} [sort]
 * @property {number|null} [position] own order set by hand; empty = by name
 * @property {number|null} [parent_id]
 * @property {number} [bins]  number of compartments, 0 = none
 * @property {number} [bin_columns]  how many of them stand side by side in the shelf view, 0 = as many as fit
 * @property {number} [parent_slots]  occupied slots in the parent location (default 1)
 * @property {number} [is_dry]
 * @property {string|null} [only_status] comma list of 'new', 'opened', 'refill_new', 'sample'; '' = all (rule for the slot suggestion)
 * @property {string|null} [materials] comma list of allowed materials (empty = all)
 * @property {string|null} [custom_kinds] comma list of ids of own kinds ticked under „Nur für“
 * @property {number} [only_accessories] 1 = location only for accessories and spare parts (no filament); lives in state.accessoryLocations, not in state.locations
 * @property {number|null} [product_store] 1 = only finished products (lives in state.productLocations), 2 = filament and finished products
 */
/**
 * Project/order from /api/projects
 * @typedef {object} Project
 * @property {number} id
 * @property {string} name
 * @property {boolean} [wish_withdrawn] the guest withdrew the wish of this project
 * @property {{done:number,total:number}|null} [slip] job slip count (feature job_slip)
 * @property {number|null} [customer_id]
 * @property {string|null} [stage]
 * @property {number} [closed]
 * @property {string|null} [notes]
 * @property {string|null} [due_date]  delivery date (ISO date)
 * @property {boolean} [wish_suggestion]  only in the window: due_date is the guest's desired date (suggestion, not saved yet)
 * @property {number|null} [margin_pct]  own margin (%), empty = setting
 * @property {number} [cost]  cost of all prints (€)
 * @property {number} [sale_count]  prints with purpose „Verkauf“
 * @property {number} [sale_cost]  cost of the sale prints (€)
 * @property {number} [margin_used]  applied margin (%)
 * @property {number} [price_suggestion]  price suggestion (€)
 * @property {number} [stock_cost]  finished pieces taken from the stock (€, part of cost)
 * @property {number} [stock_planned]  reserved finished pieces (€, not yet in cost)
 * @property {boolean} [stock_margin]  the pieces count as sold in the price suggestion
 * @property {number|null} [quote_qty]  quote: quantity
 * @property {'auto'|'printed'|'planned'|null} [quote_basis]
 * @property {number|null} [quote_labor_h]  own labor in total (h)
 * @property {number|null} [quote_rate]  hourly rate (€), empty = setting
 * @property {number|null} [quote_extra]  packaging, shipping … (€)
 * @property {number|null} [quote_vat]  VAT (%), empty = setting
 * @property {number|null} [quote_round]  round unit price up to (€)
 * @property {string|null} [quote_for]  for whom (customer)
 * @property {string|null} [quote_channel]  sales channel (name from the settings)
 * @property {number|null} [quote_packaging]  packaging (€)
 */
/**
 * booked print from /api/prints
 * @typedef {object} PrintRecord
 * @property {number} id
 * @property {string} name
 * @property {string} date
 * @property {number|null} [printer_id]
 * @property {number} [grams]
 * @property {number} [cost_total]
 */
/**
 * Customer from /api/customers
 * @typedef {object} Customer
 * @property {number} id
 * @property {string} name
 * @property {string|null} [customer_no]  customer number
 */
/**
 * Options for formOpenModal()
 * @typedef {object} ModalOptions
 * @property {string} title
 * @property {string} body  HTML of the content
 * @property {string} [submitLabel]
 * @property {string} [cancelLabel]
 * @property {function(HTMLFormElement): (boolean|void|Promise<boolean|void>)} [onSubmit]
 * @property {function(): void} [onDelete]
 */
/**
 * Field definition from FIELDS
 * @typedef {{ k: string, l: string, type?: string, list?: string, req?: boolean, full?: boolean, hint?: string, feat?: string,
 * below?: boolean, weights?: boolean, accessories?: boolean,
 * options?: Object<string,string>, placeholder?: string, colorName?: string, more?: boolean, moreValue?: string }} AppField
 */
/**
 * Remaining weight of a spool (stockRemainingInfo)
 * @typedef {{ pct: number, cls: 'ok'|'mid'|'low', g: number }} AppRestInfo
 */
/**
 * Empty spool weight and origin (tareOf)
 * @typedef {{ g: number, src: string }} AppTare
 */
/**
 * Occupancy of a storage location (locUsage)
 * @typedef {{ used: number, direct: number, kids: number, cap: number|null, free: number|null, samples?: Array<{ name: string, used: number, cap: number|null }> }} AppLocUsage
 */
/**
 * Data sheet of a variety from /api/sorts
 * @typedef {{ manufacturer: string, material: string, color?: string, min_stock?: number|null, stopped?: boolean,
 * lead_days?: number|null, nozzle_temp?: string, bed_temp?: string, plate?: string, density?: number|null,
 * td?: number|null, flow_ratio?: number|null, k_value?: number|null, studio_profile?: string, notes?: string, extra?: object }} AppSort
 * */
/**
 * Hit from /api/filamentdb
 * @typedef {{ m: string, mat: string, n: string, hex?: string, w?: number, sw?: number, st?: string, et?: number[], bt?: number[], flow?: number, d?: number, own?: boolean,
 * src?: string, more?: string }} AppFdbItem
 */
/**
 * State of the filament database search
 * @typedef {{ q: HTMLInputElement, items: AppFdbItem[], picking: boolean, auto: boolean }} AppFdbState
 */
/**
 * Header data of the stock page (stockPageData)
 * @typedef {{ active: Spool[], under: Array<AppSort & {present: number}>, dry: Spool[], undecided: Spool[] }} AppStockPageData
 */
/**
 * Answer of GET stock-summary ("view only" gets no value and no unpriced)
 * @typedef {{ grams: number, unknown: number, low_ids: number[], value?: number, unpriced?: number, last_use: Record<number, string> }} AppStockSummary
 */
/**
 * One button of a filter group (cap = occupancy of a storage location, depth = level in the tree)
 * @typedef {{ v: string, label: string, n: number, cap?: string, depth?: number }} AppStockChoice
 */
/**
 * Drawing context of the stock list
 * @typedef {{ presentCount: Map<string, number>, autoOpen: boolean, filtered: boolean, exact: Spool[] }} AppStockCtx exact = hits by number, shown above the groups
 */
/**
 * State of the remaining weight window
 * @typedef {{ r: AppRestInfo|null, tare: AppTare|null, current: number|null, full: number, newTare?: boolean }} AppRestCtx
 */
/**
 * Empty prediction of a spool (/api/forecast)
 * @typedef {{ days: number, per_week_g: number, date: string }} AppForecast
 */
/**
 * Response of /api/shelfwarmers
 * @typedef {{ days: number, spools: Array<{ id: number, label: string, rest: number|null, where: string, last_use: string|null, idle: number, color?: string, color_hex?:
 * string }> }} AppShelfwarmers
 */
/**
 * Empty spool variety from /api/emptyspools
 * @typedef {{ id: number, manufacturer: string, name: string, size_g: number, count: number, tare_g?: number|null }} AppEmptySpool
 */
/**
 * Origin „aus Bestellmail“ of a goods receipt (draft.ki)
 * @typedef {object} AppReceiptKi
 * @property {string} [name]
 * @property {string} [source]
 * @property {number|null} [total]  total according to the mail including shipping
 * @property {string[]} [warnings]
 * @property {object[]} [next]  further orders of the same mail
 * @property {number} [job_id]
 * @property {number} [step]  this order is the step-th …
 * @property {number} [steps]  number of orders from the same email
 * @property {string} [shop_raw]  shop name as it appears in the email
 * @property {string} [currency]
 */
/**
 * Line in the goods receipt (draft.items) or in the incoming list
 * @typedef {object} AppReceiptLine
 * @property {string} [line_id] line of the incoming entry the goods receipt comes from
 * @property {'spool'|'hotend'|'expense'} kind
 * @property {string} [manufacturer]
 * @property {string} [material]
 * @property {string} [color]
 * @property {string} [color_hex]
 * @property {string} [more_colors]
 * @property {number|string} [weight_g]
 * @property {string} [name]  hotend name
 * @property {string} [size]
 * @property {string} [nozzle_type]
 * @property {string} [flow]
 * @property {string} [description]  accessory: what?
 * @property {string} [category]
 * @property {number|string} qty
 * @property {string} price  input text, e.g. „4,99“
 * @property {string} [notes]
 * @property {'unit'|'total'} price_mode
 * @property {string} [vat_mode]  'gross' | 'net' | '' (not said), feature purchase_vat
 * @property {number|string} [vat_pct]
 * @property {string} [location]
 * @property {boolean} [is_sample]
 * @property {boolean} [refill]
 * @property {number|string} [custom_kind]  own kind of the spool („Nur für“)
 * @property {boolean} [sealed]
 * @property {boolean} [arrived]  incoming: fully arrived
 * @property {number} [arrived_qty]  incoming: arrived of it
 * @property {number} [warranty_months]
 * @property {string} [warranty_until]
 * @property {number} [shopping_id]  shopping-list entry the line was taken from
 * @property {boolean} [shipping_in]  the price holds its shipping already (back from a receipt)
 * @property {{mail?: string, hints?: string[], assumed?: string[], ok?: string[]}} [ki]
 */
/**
 * Goods receipt in progress (draft, stored in the browser)
 * @typedef {object} AppReceiptDraft
 * @property {string} date
 * @property {string} shop
 * @property {string|number} shipping  input text (number if taken over from the order email)
 * @property {boolean} distribute_shipping
 * @property {string} [extra_shipping]  input text: shipping charged on top for this part delivery
 * @property {string} [shipping_vat_mode]  as vat_mode of a line, for the shipping
 * @property {number|string} [shipping_vat_pct]
 * @property {string} notes
 * @property {string} [order_no]
 * @property {AppReceiptLine[]} items
 * @property {number} [incoming_id]  comes from this incoming entry
 * @property {number[]} [incoming_part]  partial delivery: booked pieces per line
 * @property {boolean} [shipping_done]
 * @property {AppReceiptKi} [ki]
 * @property {ComfortTracking[]} [tracking]  shipments (function „shipments“, shipment-tracking.js)
 * @property {Record<string, number>} [places]  numbers of the storage locations the lines name (locRemember)
 */
/**
 * "Incoming" entry from /api/incoming
 * @typedef {object} AppIncoming
 * @property {number} id
 * @property {string} [shop]
 * @property {string} date
 * @property {string|null} [expected]
 * @property {string|null} [note]
 * @property {string} [order_no]
 * @property {number} [total]
 * @property {AppReceiptDraft|null} draft
 * @property {string} [created_at]  in incoming since when
 */
/**
 * Spool/hotend of a booked receipt (purchases/:id/items)
 * @typedef {object} AppPurchasePart
 * @property {number} id
 * @property {string} [manufacturer]
 * @property {string} [material]
 * @property {string} [color]
 * @property {number} [weight_g]
 * @property {string} [name]
 * @property {number|string} [size]
 * @property {string} [nozzle_type]
 * @property {string} [flow]
 * @property {number} [price]
 * @property {string|null} [in_use]  where the spool/hotend is currently in use
 * @property {boolean} [printed]  spool: printed with before
 * @property {string} [status]
 * @property {string|null} [lent_to]
 * @property {number} [used]  accessories: pieces in use or used up
 */
/**
 * grouped parts in the "back to incoming" window
 * @typedef {object} AppIncomingGroup
 * @property {'spool'|'hotend'|'expense'} kind
 * @property {string|number} key
 * @property {string} label
 * @property {AppPurchasePart[]} [free]
 * @property {AppPurchasePart[]} [used]
 * @property {{id: number, name: string, price: number, qty: number, used?: number}} [exp]
 * @property {number} [total]
 * @property {number} [usedPieces]  accessories: pieces that stay booked
 */
/**
 * Counters of the purchase tabs
 * @typedef {{ list: number, wish: number, inflow: number }} AppPurchaseCounts
 */
/**
 * Hotend/nozzle from /api/hotends
 * @typedef {object} AppHotend
 * @property {number} id
 * @property {string} name
 * @property {string} [manufacturer]
 * @property {number|null} [size]
 * @property {string} [nozzle_type]
 * @property {string} [flow]
 * @property {'stock'|'installed'|'defective'|'retired'} status
 * @property {number} [price]
 * @property {string} [purchase_date]
 * @property {string} [location]
 * @property {string} [shop]
 * @property {string} [notes]
 * @property {number|null} [printer_id]
 * @property {number|null} [tool_slot]  tool index in the printer from 0 (H2D/H2C: 0 = left, 1 = right)
 * @property {number} [changer]  1 = sits in the nozzle changer of this slot
 * @property {number|null} [slot_compartment]  compartment in the changer
 * @property {string|null} [serial]  serial number (assignment via the live data, lib/printers/hotend-detection.js)
 * @property {'open'|'later'|null} [missing]  question "no longer in the printer – where to put it?" (lib/printers/hotend-detection.js)
 */
/**
 * Shop link of a shopping list entry
 * @typedef {object} AppShopLink
 * @property {number} [id]
 * @property {number} [n]
 * @property {string} host
 * @property {string} [url]
 * @property {string} [title]
 * @property {number|null} [price]
 * @property {number|null} [list_price]
 * @property {string} [via]  'ki' = price read by the AI
 * @property {number|null} [ship]
 * @property {boolean} [ship_known]
 * @property {number|null} [free_from]
 * @property {number|null} [available]  0 = sold out
 * @property {string} [error]
 * @property {boolean} [best]
 * @property {number} [pack_qty]  spools in the set (1 = single spool)
 * @property {number} [packs]  packs needed for the quantity
 * @property {number} [surplus]  spools left over
 * @property {number|null} [per_spool]  price per spool
 * @property {number|null} [per_kg]  price per kg (spool weight known)
 * @property {boolean|number} [extra]  added via the shop search
 */
/**
 * Entry on the shopping/wish list from /api/shopping (often used fields)
 * @typedef {object} AppShopItem
 * @property {number} id
 * @property {'spool'|'other'} kind
 * @property {number|null} [custom_kind]  own kind the filament is wanted for
 * @property {string} [manufacturer]
 * @property {string} [material]
 * @property {string} [color]
 * @property {string} [color_hex]
 * @property {string} [description]
 * @property {number} qty
 * @property {number|boolean} [wish]
 * @property {number|null} [group_id]
 * @property {number} [prio]
 * @property {number|null} [price]  own price
 * @property {number|null} [effective_price]
 * @property {number|null} [line_total] price of the whole entry
 * @property {number} [buy_qty] rolls that arrive (whole sets)
 * @property {number} [set_size] rolls per pack
 * @property {string} [url]
 * @property {AppShopLink[]} [links]
 * @property {number|null} [shop_price]
 * @property {string} [shop_title]
 * @property {string} [shop_error]
 * @property {number|null} [shop_available]
 * @property {string} [shop_checked_at]
 * @property {string} [best_url]
 * @property {string} [best_host]
 * @property {number|null} [best_ship]
 * @property {number|null} [best_ship_cost]
 * @property {number|null} [best_free_from]
 * @property {string} [signal]
 * @property {number} [in_stock]
 * @property {string} [notes]
 * @property {number|null} [target_price]
 * @property {boolean} [target_hit]  wish price reached
 * @property {number} [default_shipping]
 * @property {boolean|null} [best_ship_known]  false = shipping estimated
 * @property {number|null} [shop_list_price]
 * @property {Array<{ min: number, price: number }>|null} [tiers]  quantity tiers (Bambu)
 * @property {number|null} [tier_price]  tier price at bambu_qty spools
 * @property {{ missing: number, price: number, min: number }|null} [next_tier]  next price tier
 * @property {number|null} [bambu_qty]  Bambu spools on the list (only for Bambu entries)
 * @property {number|null} [last_price]  last purchase price
 * @property {number|null} [last_list_price]
 * @property {string|null} [last_date]  ISO date of the last purchase
 * @property {string|null} [last_shop]
 * @property {string} [last_scope]  'same' = exactly this variety, otherwise description of the comparison
 * @property {number|null} [min_price]  lowest purchase price so far
 * @property {number|null} [hist_low]  lowest price in the price history
 * @property {number|null} [hist_high]  highest price in the price history
 * @property {number} [hist_days]  days with price history
 */
/**
 * Form state of a shopping/wish list entry (new or being edited)
 * @typedef {object} AppShoppingItem
 * @property {number} [id]
 * @property {'spool'|'other'} kind
 * @property {number} [qty]
 * @property {number|boolean} [wish]
 * @property {number|string} [group_id]
 * @property {number|string} [prio]
 * @property {string} [url]
 * @property {string|null} [url2]
 * @property {AppShopLink[]} [links]
 */
/**
 * Project folder from /api/shop_groups
 * @typedef {{ id: number, name: string, prio?: number, notes?: string }} AppShopGroup
 */
/**
 * precomputed data of the page shopping/wish list (shoppingListContext)
 * @typedef {object} AppPurchaseCtx
 * @property {AppShopItem[]} all
 * @property {Map<number, AppShopGroup>} gById
 * @property {boolean} wishTab
 * @property {AppShopItem[]} items
 * @property {AppShopItem[]} withPrice
 * @property {number} defaultShipping
 * @property {{h: string, sub: number, n: number, s: number, known: boolean, missing: number|null}[]} shipRows
 * @property {function(AppShopItem): (AppShopGroup|null)} groupOf
 * @property {number} sum
 * @property {number} shipSum
 * @property {boolean} shipGuess
 * @property {AppShopGroup[]} shownGroups
 * @property {AppPurchaseCounts} [tabCounts]
 * @property {Map<string, AppShopItem[]>} [lists] entries per mark, drawn by pagesDrawRows
 */
/**
 * Daily value from shopping/:id/history (link = number of the shop link)
 * @typedef {{ date: string, link: number, price: number, available?: number }} AppPriceRow
 */
/**
 * Hit of the shop search (shopping/:id/find)
 * @typedef {object} AppShopFind
 * @property {string} host
 * @property {string} title
 * @property {string} url
 * @property {number|null} price
 * @property {'sure'|'fits'|'check'} match old data: sure, fits, check
 * @property {string} [note]
 * @property {number|null} [ship]
 * @property {boolean} [ship_known]
 * @property {number|null} [free_from]
 * @property {number} [total]
 * @property {number} [available]
 * @property {boolean} [unsupported]
 * @property {boolean} [readable]
 * @property {number} [pack_qty] spools per pack, from the title
 */
/**
 * Individual item of an order in /api/costs (spool or hotend)
 * @typedef {object} AppCostItem
 * @property {string} label
 * @property {number} price
 * @property {number} [list_price]
 * @property {string} [date]
 * @property {string} [shop]
 * @property {string} [manufacturer]
 * @property {string} [sort]
 * @property {string} [color]
 * @property {string} [color_hex]
 * @property {string} [status]
 * @property {number|null} [printer_id]
 */
/**
 * Item from /api/costs
 * @typedef {object} AppCostEntry
 * @property {string} kind  'expense', 'plate', 'hotends' or filament/shipping item
 * @property {Record<string, number>} [amount_shares]  a shared plate: what each printer carries of it
 * @property {number} [id]
 * @property {number} [purchase_id]
 * @property {string} description
 * @property {string} date
 * @property {string} category
 * @property {number} amount
 * @property {string} [shop]
 * @property {string} [notes]
 * @property {string} [order_no]
 * @property {number|null} [printer_id]
 * @property {string} [warranty_until]
 * @property {number} [shopping_id]  shopping-list entry the line was taken from
 * @property {number|boolean} [counts_for_print]
 * @property {AppCostItem[]} [children]
 */
/**
 * Group in the cost list (by manufacturer/variety)
 * @typedef {{ name: string, items: AppCostItem[], sum: number }} AppCostsGroup
 */
/**
 * shared state of the costs page
 * @typedef {object} AppCostsCtx
 * @property {AppCostEntry[]} entries
 * @property {Printer[]} prs
 * @property {function(number): string} prName
 * @property {function(): Promise<void>} after
 * @property {string} [today]
 * @property {boolean} [deep] first draw only: the page was redrawn further down (pagesKeepScroll)
 */
/**
 * Spending of one year: total, filament, other and "hotends & nozzles"
 * @typedef {Object<string, number>} AppYearSpending
 */
/**
 * Period of an analysis (lib/util/period.js, selection in period.js)
 * @typedef {object} AppPeriod
 * @property {string} key 6m, 12m, all, YYYY or YYYY-MM
 * @property {string} [from] first day (YYYY-MM-DD), from the server in Europe/Berlin – the month name is derived from it (F9-07)
 * @property {boolean} all without date limit
 * @property {'day'|'month'|'year'} unit bars per day, month or year
 * @property {string[]} buckets bars, oldest first
 * @property {string[]} years selectable years, newest first
 */
/**
 * Response of /api/stats
 * @typedef {object} AppStats
 * @property {AppPeriod|null} [period] selected period (null without the period query parameter)
 * @property {number} total
 * @property {{count: number, value: number}} stock
 * @property {{count: number, value: number}} used
 * @property {Array<{cat: string, amount: number}>} byCategory
 * @property {Array<{month: string, amount: number}>} byMonth
 * @property {Array<{year: string, cat: string, amount: number}>} byYear
 * @property {Array<{material: string, bought: number, in_stock: number, spent: number, avg_price: number, per_kg: number|null}>} byMaterial
 * @property {Array<{manufacturer: string, bought: number, spent: number, avg_price: number, per_kg: number|null}>} byManufacturer
 */
/**
 * Printer in /api/insights → by_printer.printers
 * @typedef {object} AppPrinterCost
 * @property {number} id
 * @property {string} name
 * @property {number} [active]
 * @property {number} total
 * @property {number} price
 * @property {number} [ams_price] purchase price of the AMS on this printer (purchase receipt)
 * @property {string} [purchase_date]
 * @property {number} extras
 * @property {number} material
 * @property {number} power
 * @property {number} prints
 * @property {number} grams
 * @property {number} hours
 * @property {number} [kwh]
 * @property {Array<{label: string, date: string, cat: string, price: number}>} items
 */
/**
 * Cost rates per print hour (from /api/insights or Settings › Costs)
 * @typedef {object} CostRates
 * @property {number} depreciation_per_h  depreciation (€/h)
 * @property {number} power_per_h  electricity (€/h)
 * @property {number} consumables_per_h  wear parts (€/h)
 * @property {{ name: string, depreciation_per_h: number, power_per_h: number }[]} [per_printer] with several printers
 * @property {string} consumables_source  where the wear rate comes from
 * @property {string} [power_note]  sentence about the price an estimate used (only with a tariff)
 * @property {number} [consumables_sum]  total of the wear parts (€)
 * @property {number} [consumables_hours]  print hours over which they are spread
 */
/**
 * Response of /api/insights
 * @typedef {object} AppInsights
 * @property {AppPeriod|null} [period] selected period (null without the period query parameter)
 * @property {PeriodCompare|null} [compare] key figures of the period and of the stretch before (null without a period)
 * @property {Array<any>} [waste] failed prints and waste of the period
 * @property {{count: number, hours: number, cost: number, failed: number, partial: number, grams: number, failed_grams: number, failed_cost: number,
 *   unrated?: number, unrated_g?: number, marked?: number, marked_g?: number}} prints
 * @property {Array<{reason: string, n: number}>} [fail_reasons]
 * @property {Array<{material: string, grams: number, rated_g: number, failed: number}>} fail_by_material
 * @property {CostRates} rates
 * @property {{printers: AppPrinterCost[], unassigned_expenses: number}} [by_printer]
 * @property {Array<{month: string, kg: number}>} months
 * @property {string|null} [usage_since]
 * @property {{spools: number, g: number, cost: number}|null} [shortfall] what the stocktakings could not find
 * @property {Array<{material: string, kg: number, cost: number}>} [use_by_material]
 * @property {Array<{material: string, color: string, color_hex: string, manufacturer: string, kg: number}>} [use_by_color]
 * @property {Array<{name: string, closed: number, prints: number, grams: number, hours: number, cost: number}>} [top_projects]
 * @property {Array<{label: string, remaining_g: number, per_week_g: number, days: number}>} reach
 * @property {Array<{description: string, date: string, order_no: string, warranty_until: string}>} warranties
 * @property {Array<{name: string, n: number, bad: number, rate: number}>} [fail_by_plate]  failure rate per build plate
 * @property {Array<{name: string, n: number, bad: number, rate: number}>} [fail_by_hotend]  failure rate per hotend
 * @property {Array<{material: string, reason: string, n: number}>} [fail_mat_reason]  common reasons per material
 * @property {number} [flawed]  prints with defects
 */
/**
 * Booking from /api/spoolusage
 * @typedef {object} AppSpoolUsageRow
 * @property {string} kind  'print' or 'empty'
 * @property {number} spool_id
 * @property {string} date
 * @property {number} grams
 * @property {string} [name]
 * @property {number|boolean} [success]
 * @property {number} [unrated] 1 = outcome still open
 * @property {string} [mark] 'test' or 'aborted'
 * @property {string} [project]
 * @property {number} [cost]
 */
/**
 * Response of /api/spoolusage/<id>
 * @typedef {{ rows: AppSpoolUsageRow[], spools: Spool[] }} AppSpoolUsage
 */
/**
 * One booking of a spool for the chart of its card (history of /api/spoolusage/<id>)
 * @typedef {{ id: number, date: string, created_at: string, remaining_after: number|null, delta_g: number, source: string|null,
 *   print_id: number|null, name: string|null }} AppSpoolBooking
 */
/**
 * Chart of the spool card: a booking with its moment, the conversion into the picture and the chart itself
 * @typedef {{ b: AppSpoolBooking, t: number }} AppHistPoint
 * @typedef {{ w: number, from: number, to: number, scale: { hi: number, ticks: number[] }, x0: number, x1: number, y1: number, x: (t: number) => number,
 *   y: (g: number) => number }} AppHistFrame
 * @typedef {{ points: AppHistPoint[], rest: number|null, fc: AppForecast|null, days: number, open: boolean, full: number, now: number, range: number,
 *   width: number, shown: AppHistPoint[], frame: AppHistFrame|null, at: number }} AppHistChart
 */
/**
 * State of the usage window (pick 0 = all spools)
 * @typedef {{ d: AppSpoolUsage, s: Spool, multi: boolean, pick: number }} AppSpoolUsageCtx
 */
/**
 * Response of /api/caps/info
 * @typedef {object} AppCapsInfo
 * @property {number} last
 * @property {number} [heat_last]
 * @property {number} used
 * @property {number[]} free
 * @property {Array<{no: number, spool?: string, color?: string, color_hex?: string}>} caps
 * @property {string} [hot_dry_materials]
 */
/**
 * generated or new compartment label
 * @typedef {{ code: string, location: string|null, printed_at?: string, fresh?: boolean }} AppCompartmentLabel
 */
/**
 * flat face of a custom clip
 * @typedef {{ id: number, side: number, dir: string }} AppClipFace
 */
/**
 * own clip from /api/labels/clips
 * @typedef {{ id: number, name: string, size: number[], face: number, faces: AppClipFace[] }} AppClip
 */
/**
 * Minimum size for the QR code (mm)
 * @typedef {{ qr: number, withText: number }} AppClipNeeds
 */
/**
 * State of the window „QR-Codes drucken“
 * @typedef {object} AppCapsCtx
 * @property {AppCapsInfo} info
 * @property {Object<string, AppCompartmentLabel[]>} printed
 * @property {Spool[]} cand
 * @property {'new'|'reprint'} capMode
 * @property {Object<string, (string|null)>} newMap
 * @property {HTMLElement} [m]
 * @property {HTMLTextAreaElement} [ta]
 */
/**
 * Filament variety (n = spools present)
 * @typedef {{ manufacturer: string, material: string, color: string, n?: number }} AppSortRef
 */
/**
 * code read from a photo
 * @typedef {{ kind: 'qr'|'ean', value: string }} AppScanResult
 */
/**
 * Tab group from SUBNAV (items: [route, label, permission?])
 * @typedef {{ tab: string, nobar?: boolean, items: string[][], alt?: string[] }} AppSubnavGroup
 */
