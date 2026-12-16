import type { Contract } from "../signature.js";
import { validateContract } from "../signature.js";
import { checkedProfile, NATIVE_LITTLE_ENDIAN } from "../abi.js";
import type { LoadOptions } from "../native.js";
export function validateLoad<C extends Contract>(contract: C, options: LoadOptions, arch: string): {contract: C; options: LoadOptions; pointerBytes: 4 | 8} {
  const checked = validateContract(contract);
  const p = checkedProfile(options.profile);
  const pointerBytes = arch === "x64" || arch === "arm64" || arch === "x86_64" || arch === "aarch64" ? 8 : arch === "ia32" || arch === "x86" ? 4 : undefined;
  if (!pointerBytes || p.pointerBytes !== pointerBytes || p.littleEndian !== NATIVE_LITTLE_ENDIAN) throw new TypeError("native profile/architecture mismatch");
  if (options.metadataOwnership !== "borrowed" && options.metadataOwnership !== "owned") throw new TypeError("explicit metadata ownership required");
  return {contract: checked, options: {...options, profile:p}, pointerBytes};
}
export function pointerNumber(p: bigint): number {
  const n = Number(p);
  if (p < 0n || !Number.isSafeInteger(n)) throw new RangeError("pointer cannot be represented by this runtime");
  return n;
}
