// MQTT 3.1.1 packets that Bambu printers (lib/printers/bambu.js) and Home Assistant (lib/power/homeassistant.js) build the same way:
// string, length field (write and bounded read), packet frame, PUBLISH (QoS 0) and SUBSCRIBE (QoS 0). CONNECT differs per counterpart
// and stays there.

/**
  * MQTT string: two bytes of length (big endian), then UTF-8.
 * @param {unknown} s
 * @returns {Buffer}
  * @throws {RangeError} for more than 65,535 bytes (does not fit the length field)
 */
export const mqttString = (s) => { const b = Buffer.from(String(s), 'utf8'); const length = Buffer.alloc(2); length.writeUInt16BE(b.length); return Buffer.concat([length, b]); };

/** Remaining length in MQTT format (7 bits per byte, top bit = another byte follows). @param {number} n @returns {Buffer} */
function varLen(n) {
  const out = [];
  do {
    let d = n % 128;
    n = Math.floor(n / 128);
    if (n > 0) d |= 128;
    out.push(d);
  } while (n > 0);
  return Buffer.from(out);
}

/**
  * Complete MQTT packet from header byte and content.
 * @param {number} type first byte (packet type and flags)
 * @param {Buffer} body
 * @returns {Buffer}
 */
export const packet = (type, body) => Buffer.concat([Buffer.from([type]), varLen(body.length), body]);

/**
 * PUBLISH packet with QoS 0.
 * @param {string} topic
 * @param {unknown} payload Text (UTF-8)
  * @param {boolean} [retain] broker remembers the last value
 * @returns {Buffer}
 */
export const publishPacket = (topic, payload, retain = false) => packet(retain ? 0x31 : 0x30, Buffer.concat([mqttString(topic), Buffer.from(String(payload), 'utf8')]));

/**
  * SUBSCRIBE packet for one topic with QoS 0.
 * @param {number} id packet identifier
 * @param {string} topic
 * @returns {Buffer}
 */
export const subscribePacket = (id, topic) => packet(0x82, Buffer.concat([Buffer.from([id >> 8, id & 255]), mqttString(topic), Buffer.from([0])]));

// Limits against a foreign device at the printer IP or a foreign broker (test run 5, A2-04): an announced 256 MB packet in small pieces
// made the buffer grow and be copied anew with every piece, so the app was hardly usable for minutes. Real status messages
// of the printer are far smaller.
/** largest MQTT packet the app accepts (bytes) */
export const MQTT_MAX_PACKAGE = 4 * 1024 * 1024;
/** per MQTT the length field has at most 4 bytes */
const MQTT_MAX_LENGTH_BYTES = 4;
/**
  * Read the length field of a packet from byte 1.
 * @param {Buffer} b
  * @returns {{ len: number, start: number }|null} length and start of the content; null = field still incomplete
  * @throws {Error} length field invalid (more than 4 bytes) or packet larger than MQTT_MAX_PACKAGE
 */
export function readRemainingLength(b) {
  let mult = 1, len = 0, i = 1, byte;
  do {
    if (i > MQTT_MAX_LENGTH_BYTES) throw new Error('MQTT: ungültiges Längenfeld');
    if (i >= b.length) return null;
    byte = b[i++]; len += (byte & 127) * mult; mult *= 128;
  } while (byte & 128);
  if (len > MQTT_MAX_PACKAGE) throw new Error('MQTT: Paket zu groß');
  return { len, start: i };
}
