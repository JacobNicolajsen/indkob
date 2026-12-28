const dns = require('node:dns/promises');
const net = require('node:net');

/**
 * SSRF-værn: tjekker at en URL peger på en offentlig http(s)-adresse,
 * ikke på localhost eller interne netværk. Kaster Error med dansk besked.
 */

const blocked = new net.BlockList();
for (const [ip, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['127.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16],
  ['100.64.0.0', 10],   // CGNAT
  ['169.254.0.0', 16],  // link-local
  ['192.0.0.0', 24], ['198.18.0.0', 15],
  ['224.0.0.0', 4], ['240.0.0.0', 4],
]) blocked.addSubnet(ip, bits, 'ipv4');
for (const [ip, bits] of [
  ['::', 127],          // :: og ::1
  ['fc00::', 7],        // unique local
  ['fe80::', 10],       // link-local
  ['ff00::', 8],
  ['64:ff9b::', 96], ['2002::', 16], // kan pakke en IPv4-adresse ind
]) blocked.addSubnet(ip, bits, 'ipv6');

/** BlockList tjekker også IPv4-adresser skrevet som IPv6 (::ffff:7f00:1) */
function isPrivateIp(ip) {
  return blocked.check(ip, net.isIPv4(ip) ? 'ipv4' : 'ipv6');
}

async function assertPublicHttpUrl(rawUrl) {
  let url;
  try { url = new URL(rawUrl); } catch { throw new Error('Ugyldig URL'); }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('Kun http- og https-links er tilladt');
  }

  const host = url.hostname.replace(/^\[|\]$/g, ''); // IPv6-literal uden klammer
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error('Adressen peger på et internt netværk');
  }

  if (net.isIP(host)) {
    if (isPrivateIp(host)) throw new Error('Adressen peger på et internt netværk');
    return url;
  }

  let addrs;
  try {
    addrs = await dns.lookup(host, { all: true });
  } catch {
    throw new Error('Kunne ikke slå adressen op');
  }
  if (addrs.length === 0 || addrs.some(a => isPrivateIp(a.address))) {
    throw new Error('Adressen peger på et internt netværk');
  }
  return url;
}

/**
 * fetch der kun henter offentlige adresser — også når siden viderestiller.
 * Hvert hop tjekkes, før det følges.
 */
async function safeFetch(rawUrl, opts = {}, maxRedirects = 5) {
  let url = rawUrl;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    await assertPublicHttpUrl(url);
    const res = await fetch(url, { ...opts, redirect: 'manual' });
    const location = res.headers.get('location');
    if (![301, 302, 303, 307, 308].includes(res.status) || !location) return res;
    await res.body?.cancel();
    url = new URL(location, url).href;
  }
  throw new Error('Siden viderestiller for mange gange');
}

module.exports = { safeFetch, assertPublicHttpUrl, isPrivateIp };
