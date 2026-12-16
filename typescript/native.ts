import * as A from "./abi.js";
import type { Profile, Pointer, Word } from "./abi.js";
import { Args, Value } from "./value.js";
import { validateContract, parseSignatureTable } from "./signature.js";
import type { Contract, Arguments, Result, Scalar, ReturnCode } from "./signature.js";

/** Runtime-specific native operations. Only adapters implement this interface. */
export interface NativeTransport {
  readonly pointerBytes: 4 | 8;
  address(bytes: Uint8Array<ArrayBuffer>): Pointer;
  initialize(): Pointer;
  version(): Word;
  invoke(name: string, argv: Pointer, argc: Word, retval: Pointer): Word;
  readCString(pointer: Pointer): string;
  free(pointer: Pointer): void;
  terminate(): void;
  close(): void;
}
export interface LoadOptions {
  readonly profile: Profile;
  /** The native library's documented ownership contract must be supplied. */
  readonly metadataOwnership: "borrowed" | "owned";
  /** Maximum bytes for one input UTF-8 C string; native outputs are trusted. */
  readonly maxInputBytes?: number;
  /** Optional exact ESGetVersion expectation. */
  readonly expectedVersion?: Word;
}
export class NativeError extends Error {
  constructor(readonly code: bigint, readonly method: string) {
    super(method + " failed: ESABI status " + code);
    this.name = "NativeError";
  }
}
type Borrowed = {bytes: Uint8Array<ArrayBuffer>; address: Pointer};
type Frame = {vector: Args; result: Value; values: Value[]};
function checkedAddress(t: NativeTransport, bytes: Uint8Array<ArrayBuffer>): Pointer {
  const p = t.address(bytes);
  if (typeof p !== "bigint" || p === 0n) throw new Error("invalid native buffer address");
  A.unsignedWord(p, t.pointerBytes);
  A.unsignedWord(p + BigInt(bytes.byteLength - 1), t.pointerBytes);
  return p;
}
function aliases(p: Pointer, regions: readonly Borrowed[]): boolean {
  return regions.some(r => p >= r.address && p - r.address < BigInt(r.bytes.byteLength));
}
function cleanup(t: NativeTransport, initialized: boolean): unknown[] {
  const errors: unknown[] = [];
  if (initialized) { try { t.terminate(); } catch (error) { errors.push(error); } }
  try { t.close(); } catch (error) { errors.push(error); }
  return errors;
}
const encoder = new TextEncoder();
function stringBytes(value: string, max: number): Uint8Array<ArrayBuffer> {
  if (typeof value !== "string" || value.includes("\0")) throw new TypeError("NUL-free string required");
  if (/[\uD800-\uDFFF]/u.test(value)) throw new TypeError("well-formed Unicode string required");
  if (value.length > max) throw new RangeError("input string too large");
  const encoded = encoder.encode(value);
  if (encoded.length > max) throw new RangeError("input string too large");
  const bytes = new Uint8Array(encoded.length + 1);
  bytes.set(encoded);
  return bytes;
}
function encode(v: Value, code: string, x: Scalar, t: NativeTransport, keep: Borrowed[], max: number): void {
  if (code === "a") {
    if (x === undefined) { v.setUndefined(); return; }
    code = typeof x === "boolean" ? "b" : typeof x === "string" ? "s" : "f";
  }
  switch (code) {
    case "b": if (typeof x !== "boolean") throw new TypeError("boolean required"); v.setBool(x); break;
    case "d": if (!A.isI32(x)) throw new RangeError("i32 required"); v.setI32(x); break;
    case "u": if (!A.isU32(x)) throw new RangeError("u32 required"); v.setU32(x); break;
    case "f": if (typeof x !== "number") throw new TypeError("number required"); v.setDouble(x); break;
    case "s": {
      if (typeof x !== "string") throw new TypeError("string required");
      const bytes = stringBytes(x, max);
      const address = checkedAddress(t, bytes);
      keep.push({bytes,address});
      v.setString(address);
      break;
    }
    default: throw new TypeError("unsupported argument code");
  }
}
function decode(v: Value, expected: ReturnCode, t: NativeTransport, borrowed: readonly Borrowed[]): Scalar {
  let actual: ReturnCode;
  let value: Scalar;
  // Always release a successful owned string/script result, even if its tag
  // contradicts the caller's declared result schema.
  if (v.is(A.TYPE_STRING) || v.is(A.TYPE_SCRIPT)) {
    actual = v.is(A.TYPE_STRING) ? "s" : "script";
    const p = (actual === "s" ? v.getString() : v.getScript())!;
    if (p === 0n) throw new TypeError("null returned string pointer");
    if (aliases(p, borrowed)) throw new TypeError("native return aliases borrowed input/output storage");
    try { value = t.readCString(p); } finally { t.free(p); }
  } else if (v.is(A.TYPE_UNDEFINED)) { actual = "v"; value = undefined; }
  else if (v.is(A.TYPE_BOOL)) { actual = "b"; value = v.getBool(); }
  else if (v.is(A.TYPE_INTEGER)) { actual = "d"; value = v.getI32(); }
  else if (v.is(A.TYPE_UINTEGER)) { actual = "u"; value = v.getU32(); }
  else if (v.is(A.TYPE_DOUBLE)) { actual = "f"; value = v.getDouble(); }
  else throw new TypeError("unsupported result tag: " + v.tag);
  if (actual !== "v" && value === undefined) throw new RangeError("invalid native value");
  if (expected === "a" ? actual === "script" : expected !== actual) throw new TypeError("native result tag " + actual + " does not match " + expected);
  return value;
}

/** Synchronous direct-ABI client, not an Adobe host emulator. Trusted libraries only. */
export class ExternalLibrary<C extends Contract> {
  readonly contract: C;
  readonly profile: Profile;
  readonly version: bigint;
  private closed = false;
  private busy = false;
  private readonly maxInputBytes: number;
  private readonly frames = new Map<number, Frame>();
  private constructor(private readonly transport: NativeTransport, contract: C, p: Profile, version: bigint, maxInputBytes: number) {
    this.contract = contract; this.profile = p; this.version = version; this.maxInputBytes = maxInputBytes;
  }
  /** Takes ownership of the transport, including on failure. */
  static connect<const C extends Contract>(t: NativeTransport, contract: C, options: LoadOptions): ExternalLibrary<C> {
    let initialized = false;
    try {
      const checked = validateContract(contract);
      const p = A.checkedProfile(options.profile);
      if (p.pointerBytes !== t.pointerBytes || p.littleEndian !== A.NATIVE_LITTLE_ENDIAN) throw new TypeError("native profile mismatch");
      if (options.metadataOwnership !== "borrowed" && options.metadataOwnership !== "owned") throw new TypeError("explicit metadata ownership required");
      const max = options.maxInputBytes ?? 16 * 1024 * 1024;
      if (!Number.isSafeInteger(max) || max < 0) throw new RangeError("invalid input byte limit");
      const pointer = t.initialize();
      initialized = true;
      if (typeof pointer !== "bigint" || pointer === 0n) throw new Error("ESInitialize returned null or invalid pointer");
      A.unsignedWord(pointer, p.pointerBytes);
      let metadata: string;
      try { metadata = t.readCString(pointer); }
      finally { if (options.metadataOwnership === "owned") t.free(pointer); }
      const advertised = parseSignatureTable(metadata);
      for (const [name, m] of Object.entries(checked)) if (advertised.get(name) !== m.args) throw new TypeError("native signature mismatch: " + name);
      const version = A.signedWord(t.version(), p.wordBytes);
      if (options.expectedVersion !== undefined && version !== A.signedWord(options.expectedVersion, p.wordBytes)) throw new Error("unexpected native library version: " + version);
      return new ExternalLibrary(t, checked, p, version, max);
    } catch (error) {
      const errors = cleanup(t, initialized);
      if (errors.length) throw new AggregateError([error, ...errors], "native connection and cleanup failed");
      throw error;
    }
  }
  /** Bind a typed native method. */
  bind<K extends Extract<keyof C, string>>(name: K): (...args: Arguments<C[K]["args"]>) => Result<C[K]["returns"]> {
    if (!Object.hasOwn(this.contract, name)) throw new TypeError("undeclared method");
    return (...args) => this.invoke(name, ...args);
  }
  private frame(length: number): Frame {
    let frame = this.frames.get(length);
    if (!frame) {
      const vector = new Args(this.profile, length);
      frame = {vector, result: new Value(this.profile), values: Array.from({length}, (_, i) => vector.get(i)!)};
      this.frames.set(length, frame);
    }
    frame.result.reset();
    return frame;
  }
  invoke<K extends Extract<keyof C, string>>(name: K, ...args: Arguments<C[K]["args"]>): Result<C[K]["returns"]> {
    if (this.closed) throw new Error("library is closed");
    if (this.busy) throw new Error("reentrant native invocation");
    const method = this.contract[name];
    if (!method || !Object.hasOwn(this.contract, name)) throw new TypeError("undeclared method");
    if (args.length !== method.args.length) throw new RangeError("argument count mismatch");
    this.busy = true;
    try {
      const {vector, result, values} = this.frame(args.length);
      const keep: Borrowed[] = [];
      for (let i = 0; i < args.length; i++) encode(values[i]!, method.args[i]!, args[i], this.transport, keep, this.maxInputBytes);
      const input = args.length === 0 ? 0n : checkedAddress(this.transport, vector.bytes);
      const output = checkedAddress(this.transport, result.bytes);
      if (input !== 0n) keep.push({bytes:vector.bytes,address:input});
      keep.push({bytes:result.bytes,address:output});
      if (output === 0n || output % 8n !== 0n || (args.length && (input === 0n || input % 8n !== 0n))) throw new Error("native allocator returned incompatible address");
      const count = this.profile.wordBytes === 4 ? args.length : BigInt(args.length);
      let status: bigint;
      try { status = A.signedWord(this.transport.invoke(name, input, count, output), this.profile.wordBytes); }
      finally {
        // Keep every borrowed backing store live across the synchronous native call.
        // The transport cannot retain pointers after returning.
        for (const {bytes} of keep) if (bytes.byteLength === 0) throw new Error("detached input buffer");
        if (vector.bytes.byteLength !== vector.length * this.profile.valueSize || result.bytes.byteLength !== this.profile.valueSize) throw new Error("detached value buffer");
      }
      if (status !== 0n) throw new NativeError(status, name);
      return decode(result, method.returns, this.transport, keep) as Result<C[K]["returns"]>;
    } finally { this.busy = false; }
  }
  close(): void {
    if (this.busy) throw new Error("cannot close during native invocation");
    if (this.closed) return;
    this.closed = true;
    this.frames.clear();
    const errors = cleanup(this.transport, true);
    if (errors.length === 1) throw errors[0];
    if (errors.length > 1) throw new AggregateError(errors, "native termination and close failed");
  }
}
