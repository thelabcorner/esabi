/** Binary declarations generated from the shared ABI revision 1 contract. */
import { PROFILE_LAYOUTS, VALUE_ALIGNMENT } from "./generated/contract.js";
export * from "./generated/contract.js";
export type Word = number | bigint;
export type Pointer = bigint;
export type ProfileName = "LONG32" | "LONG64";
export interface Profile {
  readonly name: ProfileName;
  readonly id: 1 | 2;
  readonly wordBytes: 4 | 8;
  readonly pointerBytes: 4 | 8;
  readonly valueSize: 16 | 24;
  readonly typeOffset: 8;
  readonly reservedOffset: 12 | 16;
  readonly alignment: 8;
  readonly littleEndian: boolean;
}
const canonicalProfiles = new Map<string, Profile>();
const canonicalIdentities = new WeakSet<Profile>();
export function profile(name: ProfileName, pointerBytes: 4 | 8, littleEndian = true): Profile {
  if (pointerBytes !== 4 && pointerBytes !== 8) throw new RangeError("unsupported pointer width");
  if (typeof littleEndian !== "boolean") throw new TypeError("invalid endian");
  if (name !== "LONG32" && name !== "LONG64") throw new RangeError("unsupported ABI profile");
  const {pointerBytes: widths, ...layout} = PROFILE_LAYOUTS[name];
  if (!(widths as readonly number[]).includes(pointerBytes)) throw new RangeError("unsupported ABI profile");
  const key = name + ":" + pointerBytes + ":" + littleEndian;
  let result = canonicalProfiles.get(key);
  if (!result) {
    result = Object.freeze({name, ...layout, pointerBytes, alignment: VALUE_ALIGNMENT, littleEndian});
    canonicalProfiles.set(key, result);
    canonicalIdentities.add(result);
  }
  return result;
}
export const LONG32 = profile("LONG32", 8);
export const LONG64 = profile("LONG64", 8);
export const LONG32_X86 = profile("LONG32", 4);
export const NATIVE_LITTLE_ENDIAN = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;
function integer(value: Word): bigint {
  if (typeof value === "bigint") return value;
  if (typeof value !== "number" || !Number.isSafeInteger(value)) throw new RangeError("exact integer required");
  return BigInt(value);
}
export function signedWord(value: Word, bytes: 4 | 8): bigint {
  const n = integer(value), bits = BigInt(bytes * 8);
  if (n < -(1n << (bits - 1n)) || n >= (1n << (bits - 1n))) throw new RangeError("signed word out of range");
  return n;
}
export function unsignedWord(value: Word, bytes: 4 | 8): bigint {
  const n = integer(value);
  if (n < 0n || n >= (1n << BigInt(bytes * 8))) throw new RangeError("unsigned word out of range");
  return n;
}
export function isI32(n: unknown): n is number { return typeof n === "number" && Number.isInteger(n) && n >= -2147483648 && n <= 2147483647; }
export function isU32(n: unknown): n is number { return typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= 4294967295; }
export function errorIsOk(code: Word): boolean { return code === 0 || code === 0n; }
export function errorIsFatal(code: Word): boolean { return code < 0; }
import * as contract from "./generated/contract.js";
const KNOWN = new Set<bigint>(Object.entries(contract).filter(([k]) => k.startsWith("TYPE_")).map(([,v]) => BigInt(v as number)));
export function typeIsKnown(tag: Word): boolean { return typeof tag === "bigint" ? KNOWN.has(tag) : Number.isSafeInteger(tag) && KNOWN.has(BigInt(tag)); }
export function checkedProfile(p: Profile): Profile {
  if (canonicalIdentities.has(p)) return p;
  const canonical = profile(p.name, p.pointerBytes, p.littleEndian);
  for (const key of Object.keys(canonical) as (keyof Profile)[]) if (canonical[key] !== p[key]) throw new TypeError("inconsistent profile: " + key);
  return canonical;
}
