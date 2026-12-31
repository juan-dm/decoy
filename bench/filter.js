// A filter the kernel applies to every program of a package. A network of its own doesn't cover all kinds of socket:
// a virtual machine also has a direct line to its host (vsock), and nothing in the sealed space stands in its way.
const MACHINES = { x64: { audit: 0xc000003e, socket: 41 }, arm64: { audit: 0xc00000b7, socket: 198 } };
const LOAD = 0x20, EQUAL = 0x15, ATLEAST = 0x35, RETURN = 0x06;
const ALLOW = 0x7fff0000, NOT_SUPPORTED = 0x00050000 | 97, KILL = 0x80000000;
const VSOCK = 40, ORDINARY = [1, 2, 10, 16]; // local, IPv4, IPv6, and asking the kernel about the network

/**
 * The filter as the kernel wants it. The direct line ends the program, which leaves a line in the trace. So do calls made in
 * another machine's style (32-bit ones), because their numbers mean other things and would slip past. Other kinds just don't exist.
 */
export function socketFilter(arch = process.arch) {
  const machine = MACHINES[arch];
  if (!machine) throw new Error(`No filter for ${arch}`);
  const steps = [
    [LOAD, 4], [EQUAL, machine.audit, 'next', 'kill'],
    // -1 is no call at all: it is what is left of one the tracer has already refused.
    [LOAD, 0], [EQUAL, 0xffffffff, 'allow', 'next'], [ATLEAST, 0x40000000, 'kill', 'next'], [EQUAL, machine.socket, 'next', 'allow'],
    [LOAD, 16], [EQUAL, VSOCK, 'kill', 'next'], ...ORDINARY.map((family) => [EQUAL, family, 'allow', 'next']),
    [RETURN, NOT_SUPPORTED], [RETURN, ALLOW], [RETURN, KILL],
  ];
  const end = { allow: steps.length - 2, kill: steps.length - 1 };
  const out = Buffer.alloc(steps.length * 8);
  steps.forEach(([code, value, yes, no], i) => {
    const jump = (to) => (to === undefined || to === 'next' ? 0 : end[to] - i - 1);
    out.writeUInt16LE(code, i * 8); out.writeUInt8(jump(yes), i * 8 + 2); out.writeUInt8(jump(no), i * 8 + 3); out.writeUInt32LE(value, i * 8 + 4);
  });
  return out;
}
