// "Inside" or "outside" (a11a-5, D4): Under Docker all connections seem to come from the gateway of the Docker network (172.x), which looks like a private
// home network. So a guest there counts as "outside" by default; "inside" are only networks from GATEWAY_INNER_NETWORKS. For the other install kinds
// the rule "private address = inside" stays as long as no networks are entered. Entry: insideChecker({ docker, networks }).
import net from 'node:net';

/**
 * Build a checker: says "inside" (true), "outside" (false) or "no default" (null, then the rule with private addresses applies) for an address.
 * @param {{ docker: boolean, networks: string[] }} opt networks: addresses or networks like "192.168.178.0/24"
 * @returns {(address: string) => boolean|null}
 */
export function insideChecker({ docker, networks: meshes }) {
  const list = new net.BlockList();
  for (const entry of meshes) {
    const [adr, prefix] = entry.split('/');
    const kind = net.isIPv6(adr) ? 'ipv6' : 'ipv4';
    if (prefix === undefined) list.addAddress(adr, kind); else list.addSubnet(adr, Number(prefix), kind);
  }
  return (address) => {
    if (!meshes.length) return docker ? false : null;
    const a = String(address).replace(/^::ffff:/i, '');
    return net.isIP(a) ? list.check(a, net.isIPv6(a) ? 'ipv6' : 'ipv4') : false;
  };
}
