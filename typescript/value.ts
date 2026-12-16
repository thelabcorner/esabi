import * as A from "./abi.js";
import type { Profile, Word, Pointer } from "./abi.js";
/** View of one record. Pointer fields are opaque; this class never dereferences them. */
export class Value {
  readonly profile: Profile;
  readonly bytes: Uint8Array<ArrayBuffer>;
  private readonly view: DataView<ArrayBuffer>;
  constructor(p: Profile, buffer?: ArrayBuffer, offset = 0) {
    this.profile = A.checkedProfile(p);
    const size = this.profile.valueSize;
    buffer ??= new ArrayBuffer(size);
    if (!(buffer instanceof ArrayBuffer) || (buffer as ArrayBuffer & {resizable?: boolean}).resizable) throw new TypeError("fixed ArrayBuffer required");
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > buffer.byteLength - size) throw new RangeError("record outside buffer");
    this.bytes = new Uint8Array(buffer, offset, size);
    this.view = new DataView(buffer, offset, size);
  }
  static allocate(p: Profile): Value { return new Value(p); }
  private signed(offset: number): bigint {
    return this.profile.wordBytes === 4 ? BigInt(this.view.getInt32(offset, this.profile.littleEndian)) : this.view.getBigInt64(offset, this.profile.littleEndian);
  }
  private unsigned(offset: number): bigint {
    return this.profile.wordBytes === 4 ? BigInt(this.view.getUint32(offset, this.profile.littleEndian)) : this.view.getBigUint64(offset, this.profile.littleEndian);
  }
  private putSigned(offset: number, n: bigint): void {
    if (this.profile.wordBytes === 4) this.view.setInt32(offset, Number(n), this.profile.littleEndian);
    else this.view.setBigInt64(offset, n, this.profile.littleEndian);
  }
  private putUnsigned(offset: number, n: bigint): void {
    if (this.profile.wordBytes === 4) this.view.setUint32(offset, Number(n), this.profile.littleEndian);
    else this.view.setBigUint64(offset, n, this.profile.littleEndian);
  }
  get tag(): bigint { return this.signed(8); }
  get reserved(): bigint { return this.signed(this.profile.reservedOffset); }
  get rawBits(): bigint { return this.view.getBigUint64(0, this.profile.littleEndian); }
  is(tag: Word): boolean { return this.tag === A.signedWord(tag, this.profile.wordBytes); }
  reset(): this { this.bytes.fill(0); return this; }
  private start(tag: number): void { this.reset(); this.putSigned(8, BigInt(tag)); }
  setUndefined(): this { return this.reset(); }
  setBool(value: boolean): this {
    if (typeof value !== "boolean") throw new TypeError("boolean required");
    this.start(A.TYPE_BOOL); this.putSigned(0, value ? 1n : 0n); return this;
  }
  setI32(value: number): this {
    if (!A.isI32(value)) throw new RangeError("i32 required");
    this.start(A.TYPE_INTEGER); this.putSigned(0, BigInt(value)); return this;
  }
  setU32(value: number): this {
    if (!A.isU32(value)) throw new RangeError("u32 required");
    this.start(A.TYPE_UINTEGER); this.putUnsigned(0, BigInt(value)); return this;
  }
  setDouble(value: number): this {
    if (typeof value !== "number") throw new TypeError("number required");
    this.start(A.TYPE_DOUBLE); this.view.setFloat64(0, value, this.profile.littleEndian); return this;
  }
  /** Preserve binary64 bits, including NaN payloads. */
  setDoubleBits(bits: bigint): this {
    if (typeof bits !== "bigint") throw new TypeError("bigint bit pattern required");
    A.unsignedWord(bits, 8); this.start(A.TYPE_DOUBLE); this.view.setBigUint64(0, bits, this.profile.littleEndian); return this;
  }
  private setPointer(tag: number, pointer: Pointer): this {
    if (typeof pointer !== "bigint") throw new TypeError("bigint address required");
    A.unsignedWord(pointer, this.profile.pointerBytes); this.start(tag);
    if (this.profile.pointerBytes === 4) this.view.setUint32(0, Number(pointer), this.profile.littleEndian);
    else this.view.setBigUint64(0, pointer, this.profile.littleEndian);
    return this;
  }
  setString(pointer: Pointer): this { return this.setPointer(A.TYPE_STRING, pointer); }
  setScript(pointer: Pointer): this { return this.setPointer(A.TYPE_SCRIPT, pointer); }
  setLiveObject(pointer: Pointer): this { return this.setPointer(A.TYPE_LIVE_OBJECT, pointer); }
  setLiveObjectRelease(pointer: Pointer): this { return this.setPointer(A.TYPE_LIVE_OBJECT_RELEASE, pointer); }
  private pointer(): Pointer { return this.profile.pointerBytes === 4 ? BigInt(this.view.getUint32(0, this.profile.littleEndian)) : this.view.getBigUint64(0, this.profile.littleEndian); }
  getBool(): boolean | undefined { return this.is(A.TYPE_BOOL) ? this.signed(0) !== 0n : undefined; }
  getI32(): number | undefined { if (!this.is(A.TYPE_INTEGER)) return undefined; const n = this.signed(0); return n >= -2147483648n && n <= 2147483647n ? Number(n) : undefined; }
  getU32(): number | undefined { if (!this.is(A.TYPE_UINTEGER)) return undefined; const n = this.unsigned(0); return n <= 4294967295n ? Number(n) : undefined; }
  getDouble(): number | undefined { return this.is(A.TYPE_DOUBLE) ? this.view.getFloat64(0, this.profile.littleEndian) : undefined; }
  getNumber(): number | undefined { return this.getI32() ?? this.getU32() ?? this.getDouble(); }
  getExactI32(): number | undefined { const n = this.getNumber(); return A.isI32(n) ? (n === 0 ? 0 : n) : undefined; }
  getExactU32(): number | undefined { const n = this.getNumber(); return A.isU32(n) ? (n === 0 ? 0 : n) : undefined; }
  getString(): Pointer | undefined { return this.is(A.TYPE_STRING) ? this.pointer() : undefined; }
  getScript(): Pointer | undefined { return this.is(A.TYPE_SCRIPT) ? this.pointer() : undefined; }
  getLiveObject(): Pointer | undefined { return this.is(A.TYPE_LIVE_OBJECT) || this.is(A.TYPE_LIVE_OBJECT_RELEASE) ? this.pointer() : undefined; }
}
/** Contiguous argument vector; records are views, not independent copies. */
export class Args {
  readonly profile: Profile;
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly length: number;
  constructor(p: Profile, length: number, buffer?: ArrayBuffer, offset = 0) {
    this.profile = A.checkedProfile(p);
    const size = this.profile.valueSize;
    if (!Number.isSafeInteger(length) || length < 0 || length > 0x7fffffff || !Number.isSafeInteger(length * size)) throw new RangeError("invalid argument count");
    const byteLength = length * size;
    buffer ??= new ArrayBuffer(byteLength);
    if (!(buffer instanceof ArrayBuffer) || (buffer as ArrayBuffer & {resizable?: boolean}).resizable) throw new TypeError("fixed ArrayBuffer required");
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > buffer.byteLength - byteLength) throw new RangeError("argument vector outside buffer");
    this.length = length;
    this.bytes = new Uint8Array(buffer, offset, byteLength);
  }
  static wrap(p: Profile, buffer: ArrayBuffer, length: number, offset = 0): Args {
    return new Args(p,length,buffer,offset);
  }
  get(index: number): Value | undefined {
    return Number.isSafeInteger(index) && index >= 0 && index < this.length ? new Value(this.profile, this.bytes.buffer, this.bytes.byteOffset + index * this.profile.valueSize) : undefined;
  }
  getBool(index: number): boolean | undefined { return this.get(index)?.getBool(); }
  getI32(index: number): number | undefined { return this.get(index)?.getI32(); }
  getU32(index: number): number | undefined { return this.get(index)?.getU32(); }
  getDouble(index: number): number | undefined { return this.get(index)?.getDouble(); }
  getNumber(index: number): number | undefined { return this.get(index)?.getNumber(); }
  getExactI32(index: number): number | undefined { return this.get(index)?.getExactI32(); }
  getExactU32(index: number): number | undefined { return this.get(index)?.getExactU32(); }
  getString(index: number): Pointer | undefined { return this.get(index)?.getString(); }
  getScript(index: number): Pointer | undefined { return this.get(index)?.getScript(); }
  getLiveObject(index: number): Pointer | undefined { return this.get(index)?.getLiveObject(); }
}
