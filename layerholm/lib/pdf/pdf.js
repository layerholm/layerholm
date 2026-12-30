// Small PDF writer for receipts – own code, no library. Produces PDF/A-3b (archive format), optionally with an
// embedded invoice XML (ZUGFeRD / Factur-X).
//
// What PDF/A requires and how it is solved here:
//   - Fonts embedded: TrueType as CIDFontType2 (Identity-H), shrunk to the used glyphs (ttf.js),
//     with a ToUnicode table so text stays copyable and searchable.
//   - Device-independent colors: CalRGB (sRGB-like) instead of DeviceRGB – so no ICC profile (OutputIntent) is needed.
//     Every color is set explicitly (black too), there are no device colors.
//   - XMP metadata with pdfaid (part 3, conformance B) and – for ZUGFeRD – the Factur-X extension.
//   - Attached file with /AFRelationship and a reference in the catalog (/AF).
//   - Document ID in the trailer, binary comment after the header, no encryption, no scripts.
//
// Usage (see receipt-pdf.js):
//   const doc = createPdf({ fonts: { regular, bold }, title });
//   const pg = doc.page();  pg.text(x, y, 'Hallo', { size: 10, bold: true }); pg.line(...); pg.image(img, x, y, w, h);
//   const bytes = doc.finish({ attachment: { name: 'factur-x.xml', data, description }, facturx: { level: 'EN 16931' } });
// Coordinates in points (1 pt = 1/72 inch), origin bottom left, A4 = 595.28 × 841.89.
//
// WARNING: The structure was checked with veraPDF/KoSIT as PDF/A-3b and ZUGFeRD – only change the order of objects and the texts
// of the metadata with a new check.
import { cutText } from '../../shared/cut-text.js';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { loadTtf, drawnText } from './ttf.js';

export const A4 = { w: 595.28, h: 841.89 };
const DEFAULT_FONT_SIZE = 10;
const DEFAULT_LINE_WIDTH = 0.5;
// ToUnicode: at most 100 entries per bfchar block (limit of the CMap syntax)
const BFCHAR_BLOCK = 100;
// Subset prefixes (6 capital letters + "+", as usual) per font
const FONT_NAMES = { F1: 'AAAAAA+Regular', F2: 'BBBBBB+Bold' };

/**
  * Color as [r, g, b] with values 0–1.
 * @typedef {[number, number, number]} Rgb
 */

/**
  * Drawing options for text.
 * @typedef {object} TextOptions
  * @property {number} [size] font size in points
 * @property {boolean} [bold]
 * @property {Rgb} [color]
 * @property {'left'|'right'|'center'} [align]
 * @property {number} [angle] turned by this many degrees, the middle of the text at x/y
 */

/**
 * Embedded font: loaded TrueType file and used glyphs (glyph number → Unicode).
 * @typedef {{ ttf: import('./ttf.js').TtfFont, used: Map<number, number> }} EmbeddedFont
 */

/**
  * An image added to the PDF (result of addImage).
 * @typedef {{ name: string, n: number, w: number, h: number, alpha: boolean }} ImageRef
 */

/** Number for the content stream: at most two decimal places, without superfluous zeros. @param {number} value @returns {string} */
const num = (value) => (Math.round(value * 100) / 100).toString();

/** Color values for a color operator. @param {Rgb} rgb @returns {string} */
const colorOps = (rgb) => rgb.map(num).join(' ');

const HALF_TURN_DEGREES = 180;
const RADIANS_PER_DEGREE = Math.PI / HALF_TURN_DEGREES;
const HALF = 0.5;
const MATRIX_DIGITS = 4;
/** Text position; turned text has its middle at x/y. @param {number} x @param {number} y @param {number} startX @param {number} width @param {number} [angle] @returns {string} */
const textPlace = (x, y, startX, width, angle) => {
  if (!angle) return `${num(startX)} ${num(y)} Td`;
  const rad = angle * RADIANS_PER_DEGREE, cos = Math.cos(rad), sin = Math.sin(rad);
  return `${[cos, sin, -sin, cos].map((v) => v.toFixed(MATRIX_DIGITS)).join(' ')} ${num(x - cos * width * HALF)} ${num(y - sin * width * HALF)} Tm`;
};

/** PDF text string: plain ASCII in parentheses, otherwise UTF-16BE with a byte order mark (umlauts in descriptions). @param {unknown} value @returns {string} */
const pdfStr = (value) => {
  const text = String(value).replace(/[\r\n]/g, ' ');
  if (/^[\x20-\x7e]*$/.test(text)) return `(${text.replace(/[\\()]/g, '\\$&')})`;
  return `<FEFF${Buffer.from(text, 'utf16le').swap16().toString('hex').toUpperCase()}>`;
};
/** Text for Info/XMP: XML-safe only. @param {unknown} value @returns {string} */
const xmlEsc = (value) => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// sRGB-like CalRGB values (white point D65, gamma 2.2, matrix sRGB → XYZ)
const CALRGB = '[/CalRGB << /WhitePoint [0.9505 1 1.089] /Gamma [2.2 2.2 2.2] /Matrix [0.4124 0.2126 0.0193 0.3576 0.7152 0.1192 0.1805 0.0722 0.9505] >>]';
const CALGRAY = '[/CalGray << /WhitePoint [0.9505 1 1.089] /Gamma 2.2 >>]';
// PDF measures glyph widths in 1/1000 of the font size; TrueType in its own units (unitsPerEm)
const PDF_GLYPH_UNITS = 1000;
// Required stroke weight in the font descriptor; TrueType has none, 80 is the usual estimate
const STEM_V = 80;
// Substitute width for glyphs without an entry in /W (does not occur, since all used glyphs are listed)
const DEFAULT_GLYPH_WIDTH = 500;
// Fixed frame lines of the ToUnicode CMap (Adobe default for identity mappings)
const CMAP_HEADER = [
  '/CIDInit /ProcSet findresource begin',
  '12 dict begin',
  'begincmap',
  '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def',
  '/CMapName /Adobe-Identity-UCS def',
  '/CMapType 2 def',
  '1 begincodespacerange',
  '<0000> <FFFF>',
  'endcodespacerange',
].join('\n');
const CMAP_FOOTER = ['endcmap', 'CMapName currentdict /CMap defineresource pop', 'end', 'end'].join('\n');
// namespace of the Factur-X XMP extension
const FACTURX_NS = 'urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#';
// properties in the Factur-X extension schema: [name, description]
const FACTURX_PROPERTIES = [
  ['DocumentFileName', 'Name der eingebetteten XML-Rechnung'],
  ['DocumentType', 'INVOICE'],
  ['Version', 'Version des Factur-X-Schemas'],
  ['ConformanceLevel', 'Profil der Rechnung'],
];

/**
  * A word alone wider than the line (long address, link): break character by character instead of running over the edge.
 * @param {string} word
 * @param {number} maxWidth
 * @param {(text: string) => number} widthOf
  * @returns {string[]} full pieces and, last, the rest that goes into the next line
 */
function splitLongWord(word, maxWidth, widthOf) {
  const pieces = [];
  while (widthOf(word) > maxWidth && word.length > 1) {
    let cut = word.length - 1;
    while (cut > 1 && widthOf(word.slice(0, cut)) > maxWidth) cut--;
    const piece = cutText(word, cut) || [...word][0]; // never half a character; a character wider than the line stands alone
    pieces.push(piece);
    word = word.slice(piece.length);
  }
  pieces.push(word);
  return pieces;
}
/**
  * Wrap a paragraph word by word to a width (an empty paragraph gives an empty line).
 * @param {string} paragraph
 * @param {number} maxWidth
 * @param {(text: string) => number} widthOf
 * @returns {string[]} lines
 */
function wrapParagraph(paragraph, maxWidth, widthOf) {
  const rows = [];
  let line = '';
  for (const word of paragraph.split(/[^\S\u00a0]+/).filter(Boolean)) {
    const candidate = line ? `${line} ${word}` : word;
    if (widthOf(candidate) <= maxWidth) { line = candidate; continue; }
    if (line) { rows.push(line); line = ''; }
    const pieces = splitLongWord(word, maxWidth, widthOf);
    rows.push(...pieces.slice(0, -1));
    line = pieces[pieces.length - 1];
  }
  rows.push(line);
  return rows;
}

/**
  * ToUnicode CMap: glyph → Unicode (UTF-16BE), so text is copyable.
 * @param {number[]} usedGlyphs sorted glyph numbers
 * @param {Map<number, number>} glyphToUnicode
 * @returns {string}
 */
function toUnicodeCmap(usedGlyphs, glyphToUnicode) {
  const utf16Hex = (cp) => (cp > 0xffff ? Buffer.from(String.fromCodePoint(cp), 'utf16le').swap16().toString('hex') : cp.toString(16).padStart(4, '0'));
  const mapped = usedGlyphs.filter((g) => glyphToUnicode.get(g) != null);
  const blocks = [];
  for (let i = 0; i < mapped.length; i += BFCHAR_BLOCK) {
    const part = mapped.slice(i, i + BFCHAR_BLOCK);
    blocks.push(`${part.length} beginbfchar\n${part.map((g) => `<${g.toString(16).padStart(4, '0')}> <${utf16Hex(glyphToUnicode.get(g))}>`).join('\n')}\nendbfchar`);
  }
  return `${CMAP_HEADER}\n${blocks.join('\n')}\n${CMAP_FOOTER}`;
}

/**
  * One property of the Factur-X extension schema as an XMP line (with indentation).
 * @param {string} name property name
 * @param {string} description description of the property
 * @returns {string}
 */
function facturxProperty(name, description) {
  return `     <rdf:li rdf:parseType="Resource"><pdfaProperty:name>${name}</pdfaProperty:name>`
    + '<pdfaProperty:valueType>Text</pdfaProperty:valueType><pdfaProperty:category>external</pdfaProperty:category>'
    + `<pdfaProperty:description>${description}</pdfaProperty:description></rdf:li>`;
}

/**
  * XMP extension for Factur-X (mandatory in a ZUGFeRD PDF). Coherent template – the wording is checked.
 * @param {string} fileName name of the embedded XML
 * @param {string} level profile, e.g. "EN 16931"
 * @returns {string}
 */
function facturxXmp(fileName, level) {
  const values = '   <fx:DocumentType>INVOICE</fx:DocumentType>'
    + `<fx:DocumentFileName>${xmlEsc(fileName)}</fx:DocumentFileName><fx:Version>1.0</fx:Version>`
    + `<fx:ConformanceLevel>${xmlEsc(level)}</fx:ConformanceLevel>`;
  const extensionNamespaces = 'xmlns:pdfaExtension="http://www.aiim.org/pdfa/ns/extension/"'
    + ' xmlns:pdfaSchema="http://www.aiim.org/pdfa/ns/schema#" xmlns:pdfaProperty="http://www.aiim.org/pdfa/ns/property#"';
  // Lines are joined with \n; the empty first line gives the line break before the first block
  return [
    '',
    `  <rdf:Description rdf:about="" xmlns:fx="${FACTURX_NS}">`,
    values,
    '  </rdf:Description>',
    `  <rdf:Description rdf:about="" ${extensionNamespaces}>`,
    '   <pdfaExtension:schemas><rdf:Bag><rdf:li rdf:parseType="Resource">',
    '    <pdfaSchema:schema>Factur-X PDFA Extension Schema</pdfaSchema:schema>',
    `    <pdfaSchema:namespaceURI>${FACTURX_NS}</pdfaSchema:namespaceURI>`,
    '    <pdfaSchema:prefix>fx</pdfaSchema:prefix>',
    '    <pdfaSchema:property><rdf:Seq>',
    ...FACTURX_PROPERTIES.map(([name, description]) => facturxProperty(name, description)),
    '    </rdf:Seq></pdfaSchema:property>',
    '   </rdf:li></rdf:Bag></pdfaExtension:schemas>',
    '  </rdf:Description>',
  ].join('\n');
}
/**
 * XMP metadata (PDF/A identification, title, author, timestamps, producer; optionally Factur-X).
 * @param {{ title: string, author: string, isoDate: string, facturxPart: string }} info
 * @returns {string}
 */
function xmpPacket({ title, author, isoDate, facturxPart }) {
  const creator = author ? `<dc:creator><rdf:Seq><rdf:li>${xmlEsc(author)}</rdf:li></rdf:Seq></dc:creator>` : '';
  const dublinCore = '<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/">'
    + `<dc:title><rdf:Alt><rdf:li xml:lang="x-default">${xmlEsc(title)}</rdf:li></rdf:Alt></dc:title>${creator}</rdf:Description>`;
  const xmpBasic = '<rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/">'
    + `<xmp:CreateDate>${isoDate}</xmp:CreateDate><xmp:ModifyDate>${isoDate}</xmp:ModifyDate>`
    + '<xmp:CreatorTool>Layerholm</xmp:CreatorTool></rdf:Description>';
  return `<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/"><pdfaid:part>3</pdfaid:part><pdfaid:conformance>B</pdfaid:conformance></rdf:Description>
  ${dublinCore}
  ${xmpBasic}
  <rdf:Description rdf:about="" xmlns:pdf="http://ns.adobe.com/pdf/1.3/"><pdf:Producer>Layerholm</pdf:Producer></rdf:Description>${facturxPart}
</rdf:RDF></x:xmpmeta>
<?xpacket end="w"?>`;
}

/**
 * New PDF document.
 * @param {{ fonts: { regular: string, bold: string }, title?: string, author?: string, lang?: string }} options
 * @returns {{ page: (w?: number, h?: number) => object, addImage: (im: object) => ImageRef, finish: (options?: object) => Buffer }}
 */
export function createPdf({ fonts, title = 'Dokument', author = '', lang: long = 'de-DE' }) {
  const objects = []; // object contents (Buffer or text); number = index + 1
  /**
    * Append an object.
   * @param {Buffer|string|null} content content
   * @returns {number} object number
   */
  const add = (content) => { objects.push(content); return objects.length; };
  /** Reserve an object number up front (content follows with set). @returns {number} object number */
  const reserve = () => add(null);
  /**
   * Set the content of a reserved object.
   * @param {number} n object number
   * @param {string} content content
   * @returns {void}
   */
  const set = (n, content) => { objects[n - 1] = content; };
  /**
    * Build a stream object (dictionary + data), compressed with Flate by default.
    * @param {string} dict entries of the stream dictionary without /Length and /Filter
   * @param {Buffer} data content
    * @param {boolean} [compress] false = unchanged (JPEG, XMP metadata)
   * @returns {Buffer}
   */
  const stream = (dict, data, compress = true) => {
    const body = compress ? zlib.deflateSync(data) : data;
    const header = `<< ${dict}${compress ? ' /Filter /FlateDecode' : ''} /Length ${body.length} >>\nstream\n`;
    return Buffer.concat([Buffer.from(header, 'latin1'), body, Buffer.from('\nendstream', 'latin1')]);
  };

  // Fonts: F1 = normal, F2 = bold; remember per font which glyphs were used (for subset and widths)
  const embeddedFonts = {
    F1: { ttf: loadTtf(fonts.regular), used: new Map() },
    F2: { ttf: loadTtf(fonts.bold), used: new Map() },
  };
  /**
   * Font for the style.
   * @param {boolean} [bold] bold?
   * @returns {EmbeddedFont}
   */
  const fontOf = (bold) => (bold ? embeddedFonts.F2 : embeddedFonts.F1);
  /**
    * Text → hex of the glyph numbers (2 bytes per character, Identity-H); also remembers glyph → Unicode for the ToUnicode table.
   * @param {EmbeddedFont} font font from embeddedFonts
   * @param {unknown} text
   * @returns {string} hex string in angle brackets
   */
  const encode = (font, text) => {
    let hex = '';
    for (const ch of drawnText(font.ttf.resolve, text)) {
      // unknown character → "?"; if that is missing too (or the space), it is omitted (no .notdef)
      const { g, uni } = font.ttf.resolve(ch.codePointAt(0));
      if (!g) continue;
      if (!font.used.has(g)) font.used.set(g, uni);
      hex += g.toString(16).padStart(4, '0');
    }
    return `<${hex}>`;
  };
  const images = [];
  const pages = [];

  /**
    * Draw text (append operators to `ops`).
   * @param {string[]} ops content stream of the page
   * @param {number} x
   * @param {number} y
   * @param {string} text
   * @param {TextOptions} opt
   * @returns {number} text width in points
   */
  function drawText(ops, x, y, text, opt) {
    const font = fontOf(opt.bold), size = opt.size || DEFAULT_FONT_SIZE;
    const textWidth = font.ttf.width(text, size);
    const startX = opt.align === 'right' ? x - textWidth : opt.align === 'center' ? x - textWidth / 2 : x, place = textPlace(x, y, startX, textWidth, opt.angle);
    ops.push(`/CS0 cs ${colorOps(opt.color || [0, 0, 0])} sc BT /${opt.bold ? 'F2' : 'F1'} ${num(size)} Tf ${place} ${encode(font, text)} Tj ET`);
    return textWidth;
  }
  /**
    * Draw a straight line (append operators to `ops`; default: black, thin).
   * @param {string[]} ops content stream of the page
   * @param {number} x1 start x in points
   * @param {number} y1 start y in points
   * @param {number} x2 end x in points
   * @param {number} y2 end y in points
    * @param {{ color?: Rgb, width?: number }} opt color and stroke width
   * @returns {void}
   */
  function drawLine(ops, x1, y1, x2, y2, opt) {
    ops.push(`/CS0 CS ${colorOps(opt.color || [0, 0, 0])} SC ${num(opt.width || DEFAULT_LINE_WIDTH)} w ${num(x1)} ${num(y1)} m ${num(x2)} ${num(y2)} l S`);
  }
  /**
    * Fill a rectangle without a border (append operators to `ops`; default: white).
   * @param {string[]} ops content stream of the page
   * @param {number} x left edge in points
   * @param {number} y bottom edge in points
   * @param {number} rectWidth width in points
    * @param {number} rectHeight height in points
    * @param {{ fill?: Rgb }} opt fill color
   * @returns {void}
   */
  function drawRect(ops, x, y, rectWidth, rectHeight, opt) {
    ops.push(`/CS0 cs ${colorOps(opt.fill || [1, 1, 1])} sc ${num(x)} ${num(y)} ${num(rectWidth)} ${num(rectHeight)} re f`);
  }

  /**
   * Create a new page.
   * @param {number} [w] width in points (default A4)
    * @param {number} [h] height in points
   * @returns {object} drawing functions of the page: text, width, wrap, line, rect, image (plus w, h)
   */
  function page(w = A4.w, h = A4.h) {
    const ops = [];
    /** Text width in points. @type {(text: string, opt?: TextOptions) => number} */
    const width = (text, opt = {}) => fontOf(opt.bold).ttf.width(text, opt.size || DEFAULT_FONT_SIZE);
    const pg = {
      w, h,
      // text; returns the text width
      text: (x, y, text, opt = {}) => drawText(ops, x, y, text, opt),
      width,
      // wrap text to a width → lines (line breaks in the text start a new paragraph)
      wrap: (text, maxWidth, opt = {}) => String(text ?? '').split(/\n/).flatMap((para) => wrapParagraph(para, maxWidth, (s) => width(s, opt))),
      /** Draw a straight line (see drawLine). */
      line: (x1, y1, x2, y2, opt = {}) => drawLine(ops, x1, y1, x2, y2, opt),
      /** Fill a rectangle (see drawRect). */
      rect: (x, y, rectWidth, rectHeight, opt = {}) => drawRect(ops, x, y, rectWidth, rectHeight, opt),
      // img = result of addImage(); fit the image into the rectangle
      image(img, x, y, imageWidth, imageHeight) { ops.push(`q ${num(imageWidth)} 0 0 ${num(imageHeight)} ${num(x)} ${num(y)} cm /${img.name} Do Q`); },
    };
    pages.push({ w, h, ops });
    return pg;
  }

  /**
    * Add an image (once per image; then draw it on pages with pg.image).
    * @param {any} im { kind: 'jpeg', data, w, h, comps } or { kind: 'raw', data (RGB/gray), alpha?, w, h, comps } (images.js)
   * @returns {ImageRef}
   */
  function addImage(im) {
    const name = `Im${images.length + 1}`;
    const colorSpace = im.comps === 1 ? CALGRAY : CALRGB;
    // Transparency as a soft mask: per the PDF standard always DeviceGray (allowed for PDF/A – a mask is not a color)
    // fully opaque (all alpha values 255)? then no mask – saves space and transparency on the page
    const alpha = im.alpha && im.alpha.some((v) => v !== 255) ? im.alpha : null;
    const smask = alpha ? ` /SMask ${add(stream(`/Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace /DeviceGray /BitsPerComponent 8`, alpha))} 0 R` : '';
    const dict = `/Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace ${colorSpace} /BitsPerComponent 8`;
    // take JPEG over unchanged (DCTDecode), otherwise compress raw pixels
    const n = im.kind === 'jpeg' ? add(stream(`${dict} /Filter /DCTDecode`, im.data, false)) : add(stream(`${dict}${smask}`, im.data));
    const ref = { name, n, w: im.w, h: im.h, alpha: !!alpha };
    images.push(ref);
    return ref;
  }

  /**
    * Write the font descriptor (metrics in PDF units) with a reference to the embedded font file.
   * @param {import('./ttf.js').TtfFont} ttf
    * @param {string} baseName font name with subset prefix
   * @param {number} fileN object number of the font file
   * @returns {number} object number of the descriptor
   */
  function writeFontDescriptor(ttf, baseName, fileN) {
    const scale = PDF_GLYPH_UNITS / ttf.unitsPerEm;
    /** Font units → PDF units. @param {number} v @returns {number} */
    const toPdf = (v) => Math.round(v * scale);
    return add(`<< /Type /FontDescriptor /FontName /${baseName} /Flags ${ttf.flags} /FontBBox [${ttf.bbox.map(toPdf).join(' ')}]`
      + ` /ItalicAngle ${ttf.italicAngle} /Ascent ${toPdf(ttf.ascent)} /Descent ${toPdf(ttf.descent)}`
      + ` /CapHeight ${toPdf(ttf.capHeight)} /StemV ${STEM_V} /FontFile2 ${fileN} 0 R >>`);
  }

  /**
    * Write the font as Type0/CIDFontType2 (after the page content, because only then are the used glyphs known).
   * @param {'F1'|'F2'} key resource name of the font
   * @param {EmbeddedFont} font
   * @returns {number} object number of the Type0 font
   */
  function writeFont(key, font) {
    const ttf = font.ttf, scale = PDF_GLYPH_UNITS / ttf.unitsPerEm;
    const baseName = FONT_NAMES[key];
    const used = [...font.used.keys()].sort((a, b) => a - b);
    const fontFile = ttf.subset(used);
    const fileN = add(stream(`/Length1 ${fontFile.length}`, fontFile));
    const descriptor = writeFontDescriptor(ttf, baseName, fileN);
    const widths = used.map((g) => `${g} [${Math.round(ttf.advance(g) * scale)}]`).join(' ');
    // CIDToGIDMap Identity: CID = glyph number
    const cidFont = add(`<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${baseName}`
      + ' /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >>'
      + ` /FontDescriptor ${descriptor} 0 R /W [${widths}] /DW ${DEFAULT_GLYPH_WIDTH} /CIDToGIDMap /Identity >>`);
    const toUnicode = add(stream('', Buffer.from(toUnicodeCmap(used, font.used), 'latin1')));
    return add(`<< /Type /Font /Subtype /Type0 /BaseFont /${baseName} /Encoding /Identity-H`
      + ` /DescendantFonts [${cidFont} 0 R] /ToUnicode ${toUnicode} 0 R >>`);
  }

  /**
    * Write fonts, shared resources and pages; fills the reserved Pages object.
   * @param {number} pagesN object number of the Pages object
   * @returns {void}
   */
  function writePages(pagesN) {
    const fontRefs = { F1: writeFont('F1', embeddedFonts.F1), F2: writeFont('F2', embeddedFonts.F2) };
    const xobjects = images.length ? ` /XObject << ${images.map((i) => `/${i.name} ${i.n} 0 R`).join(' ')} >>` : '';
    const resN = add(`<< /Font << /F1 ${fontRefs.F1} 0 R /F2 ${fontRefs.F2} 0 R >> /ColorSpace << /CS0 ${CALRGB} >>${xobjects} >>`);
    // image with transparency (SMask) on the page → PDF/A requires a transparency group with a color space (without OutputIntent)
    const group = images.some((i) => i.alpha) ? ` /Group << /Type /Group /S /Transparency /CS ${CALRGB} >>` : '';
    const kids = pages.map((p) => {
      const contents = add(stream('', Buffer.from(p.ops.join('\n'), 'latin1')));
      return add(`<< /Type /Page /Parent ${pagesN} 0 R /MediaBox [0 0 ${num(p.w)} ${num(p.h)}] /Resources ${resN} 0 R /Contents ${contents} 0 R${group} >>`);
    });
    set(pagesN, `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`);
  }
  /**
    * Write the embedded file → entries for the catalog (/AF and /Names).
   * @param {{ name: string, data: Buffer, description?: string, mime?: string, relationship?: string }|null} attachment
   * @param {string} pdfDate point in time in PDF date format (D:…Z)
   * @returns {{ af: string, names: string }} empty strings without an attachment
   */
  function writeAttachment(attachment, pdfDate) {
    if (!attachment) return { af: '', names: '' };
    const subtype = (attachment.mime || 'text/xml').replace('/', '#2F');
    const fileN = add(stream(
      `/Type /EmbeddedFile /Subtype /${subtype} /Params << /ModDate ${pdfStr(pdfDate)} /Size ${attachment.data.length} >>`,
      attachment.data,
    ));
    const specN = add(`<< /Type /Filespec /F ${pdfStr(attachment.name)} /UF ${pdfStr(attachment.name)}`
      + ` /Desc ${pdfStr(attachment.description || attachment.name)} /AFRelationship /${attachment.relationship || 'Alternative'}`
      + ` /EF << /F ${fileN} 0 R /UF ${fileN} 0 R >> >>`);
    return { af: ` /AF [${specN} 0 R]`, names: ` /Names << /EmbeddedFiles << /Names [${pdfStr(attachment.name)} ${specN} 0 R] >> >>` };
  }
  /**
   * Assemble: header, objects, cross-reference table, trailer with document ID.
   * @param {number} catalogN object number of the catalog
    * @param {string} isoDate point in time (goes into the document ID)
   * @returns {Buffer} finished PDF file
   */
  function serialize(catalogN, isoDate) {
    // binary comment after the header: tells programs the file contains binary data (PDF/A requirement)
    const chunks = [Buffer.from('%PDF-1.7\n%\xE2\xE3\xCF\xD3\n', 'latin1')];
    let pos = chunks[0].length;
    const offsets = [];
    objects.forEach((content, i) => {
      const body = Buffer.isBuffer(content) ? content : Buffer.from(String(content), 'latin1');
      const obj = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`, 'latin1'), body, Buffer.from('\nendobj\n', 'latin1')]);
      offsets.push(pos); pos += obj.length; chunks.push(obj);
    });
    const id = crypto.createHash('md5').update(`${title}${isoDate}${Math.random()}`).digest('hex');
    const xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
    chunks.push(Buffer.from(`${xref}trailer\n<< /Size ${objects.length + 1} /Root ${catalogN} 0 R /ID [<${id}> <${id}>] >>\nstartxref\n${pos}\n%%EOF\n`, 'latin1'));
    return Buffer.concat(chunks);
  }

  /**
   * Finish the PDF.
   * @param {{ attachment?: any, facturx?: { level: string }|null }} [options] attachment: { name, data (Buffer), description, mime };
    *   facturx only for ZUGFeRD (then Factur-X metadata, the attachment is mandatory)
   * @returns {Buffer} finished PDF file
   */
  function finish({ attachment = null, facturx = null } = {}) {
    const catalogN = reserve(), pagesN = reserve();
    writePages(pagesN);
    const now = new Date();
    const pdfDate = `D:${now.toISOString().replace(/[-:T]/g, '').slice(0, 14)}Z`;
    const isoDate = now.toISOString().replace(/\.\d+Z$/, 'Z');
    const { af, names } = writeAttachment(attachment, pdfDate);
    // XMP metadata (uncompressed, as PDF/A requires)
    const facturxPart = facturx ? facturxXmp(attachment.name, facturx.level) : '';
    const meta = add(stream('/Type /Metadata /Subtype /XML', Buffer.from(xmpPacket({ title, author, isoDate, facturxPart }), 'utf8'), false));
    set(catalogN, `<< /Type /Catalog /Pages ${pagesN} 0 R /Metadata ${meta} 0 R /Lang ${pdfStr(long)}${af}${names} >>`);
    return serialize(catalogN, isoDate);
  }

  return { page, addImage, finish };
}
