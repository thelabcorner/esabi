import { ExternalLibrary } from "../native.js";
import type { LoadOptions, NativeTransport } from "../native.js";
import type { Contract } from "../signature.js";
import { validateLoad, pointerNumber } from "./common.js";

// Structural runtime types keep the package independent of @types/bun.
type Symbol = { args: string[]; returns: string };
type Fn = (...args: (number | bigint | null)[]) => number | bigint;
interface BunFFI {
  dlopen(path: string, symbols: Record<string, Symbol>): {symbols: Record<string, Fn>; close(): void};
  ptr(bytes: Uint8Array<ArrayBuffer>): number;
  CString: new (pointer: number) => {toString(): string};
}
export async function load<const C extends Contract>(path: string, contract: C, options: LoadOptions): Promise<ExternalLibrary<C>> {
  const runtime = globalThis as unknown as {process: {arch: string}};
  const v = validateLoad(contract, options, runtime.process.arch);
  const id = "bun:ffi";
  const ffi = await import(id) as BunFFI;
  const word = v.options.profile.wordBytes === 4 ? "i32" : "i64";
  const symbols: Record<string,Symbol> = Object.create(null);
  symbols.ESInitialize = {args:["ptr",word], returns:"ptr"};
  symbols.ESGetVersion = {args:[], returns:word};
  symbols.ESFreeMem = {args:["ptr"], returns:"void"};
  symbols.ESTerminate = {args:[], returns:"void"};
  for (const name of Object.keys(v.contract)) symbols[name] = {args:["ptr",word,"ptr"], returns:word};
  const lib = ffi.dlopen(path,symbols), s = lib.symbols;
  const zero = word === "i32" ? 0 : 0n;
  const t: NativeTransport = {
    pointerBytes:v.pointerBytes,
    address:bytes => BigInt(ffi.ptr(bytes)),
    initialize:() => BigInt(s.ESInitialize!(null,zero) ?? 0),
    version:() => s.ESGetVersion!(),
    invoke:(name,argv,argc,retval) => s[name]!(argv === 0n ? null : pointerNumber(argv),argc,pointerNumber(retval)),
    readCString:p => new ffi.CString(pointerNumber(p)).toString(),
    free:p => { s.ESFreeMem!(pointerNumber(p)); },
    terminate:() => { s.ESTerminate!(); },
    close:() => lib.close()
  };
  return ExternalLibrary.connect(t,v.contract,v.options);
}
