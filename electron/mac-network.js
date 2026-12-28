"use strict";
// The Local Network permission on a Mac. From macOS 15 on, macOS asks the person once whether an app may
// use the local network (Apple TN3179). It covers what goes OUT to the local network: connections to
// other computers and broadcasts. Connections coming IN are not covered. For CallTime that means, without it:
//   - the discovery beacon does not leave, so OnQue Room Control cannot find this Mac by itself
//   - CallTime cannot control other CallTime computers
// and Companion or Room Control connecting in to this Mac keeps working.
// macOS gives an app no way to read the answer; a send or a connection that is blocked fails with
// EHOSTUNREACH, the same as a host that is really out of reach. So the wording says "if".
// Pure: no electron.

const WHERE = "System Settings > Privacy & Security > Local Network";
const BLOCKED_HINT = `If that computer is on this network, macOS is blocking CallTime: allow it in ${WHERE}.`;

// `release` is os.release(): Darwin 24 is macOS 15.
function gatesLocalNetwork(platform, release) {
  if (platform !== "darwin") return false;
  const major = parseInt(String(release ?? ""), 10);
  return Number.isFinite(major) && major >= 24;
}

function withBlockedHint(text, code, gated) {
  return gated && code === "EHOSTUNREACH" ? `${text}. ${BLOCKED_HINT}` : text;
}

module.exports = { gatesLocalNetwork, withBlockedHint, BLOCKED_HINT, WHERE };
