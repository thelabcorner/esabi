/** ABI revision 1; the C header is the normative binary contract. */
export const ABI_REVISION = 1;
export const TYPE_UNDEFINED = 0 as const;
export const TYPE_BOOL = 2 as const;
export const TYPE_DOUBLE = 3 as const;
export const TYPE_STRING = 4 as const;
export const TYPE_LIVE_OBJECT = 6 as const;
export const TYPE_LIVE_OBJECT_RELEASE = 7 as const;
export const TYPE_INTEGER = 123 as const;
export const TYPE_UINTEGER = 124 as const;
export const TYPE_SCRIPT = 125 as const;
export const OK = 0 as const;
export const ERR_NO_ASSIGNMENT_TARGET = 3 as const;
export const ERR_UNTERMINATED_STRING = 4 as const;
export const ERR_BAD_DIGIT = 6 as const;
export const ERR_SYNTAX = 8 as const;
export const ERR_BAD_ARGUMENTS = 20 as const;
export const ERR_OUT_OF_MEMORY = -28 as const;
export const ERR_UNCAUGHT_EXCEPTION = -29 as const;
export const ERR_BAD_URI = 31 as const;
export const ERR_BAD_ACTION = 32 as const;
export const ERR_INTERNAL = -33 as const;
export const ERR_NOT_IMPLEMENTED = -36 as const;
export const ERR_RANGE = 41 as const;
export const ERR_EVAL = 43 as const;
export const ERR_CONVERSION = 44 as const;
export const ERR_INVALID_OBJECT = 45 as const;
export const ERR_TYPE_MISMATCH = 47 as const;
export const ERR_NO_FILE = 48 as const;
export const ERR_FILE_EXISTS = 49 as const;
export const ERR_NOT_OPEN = 50 as const;
export const ERR_EOF = 51 as const;
export const ERR_IO = 52 as const;
export const ERR_PERMISSION = 53 as const;
export const ERR_CANNOT_RESOLVE = 57 as const;
export const ERR_IO_TIMEOUT = 58 as const;
export const ERR_NO_RESPONSE = 59 as const;
export const SIG_ANY = "a", SIG_BOOL = "b", SIG_I32 = "d", SIG_U32 = "u", SIG_DOUBLE = "f", SIG_STRING = "s";
export const ENTRY_INITIALIZE = "ESInitialize", ENTRY_VERSION = "ESGetVersion", ENTRY_FREE = "ESFreeMem", ENTRY_TERMINATE = "ESTerminate";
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
export function profile(name: ProfileName, pointerBytes: 4 | 8, littleEndian = true): Profile {
  if (pointerBytes !== 4 && pointerBytes !== 8) throw new RangeError("unsupported pointer width");
  if (typeof littleEndian !== "boolean") throw new TypeError("invalid endian");
  if (name === "LONG32") return Object.freeze({name, id: 1, wordBytes: 4, pointerBytes, valueSize: 16, typeOffset: 8, reservedOffset: 12, alignment: 8, littleEndian});
  if (name === "LONG64" && pointerBytes === 8) return Object.freeze({name, id: 2, wordBytes: 8, pointerBytes, valueSize: 24, typeOffset: 8, reservedOffset: 16, alignment: 8, littleEndian});
  throw new RangeError("unsupported ABI profile");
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
const KNOWN = new Set<bigint>([0n, 2n, 3n, 4n, 6n, 7n, 123n, 124n, 125n]);
export function typeIsKnown(tag: Word): boolean { return typeof tag === "bigint" ? KNOWN.has(tag) : Number.isSafeInteger(tag) && KNOWN.has(BigInt(tag)); }
export function checkedProfile(p: Profile): Profile {
  const canonical = profile(p.name, p.pointerBytes, p.littleEndian);
  for (const key of Object.keys(canonical) as (keyof Profile)[]) if (canonical[key] !== p[key]) throw new TypeError("inconsistent profile: " + key);
  return canonical;
}
