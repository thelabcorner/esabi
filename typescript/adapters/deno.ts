import { ExternalLibrary } from "../native.js";
import type { LoadOptions, NativeTransport } from "../native.js";
import type { Contract } from "../signature.js";
import { validateLoad } from "./common.js";
type Ptr = object | null;
type Symbol = {parameters: string[]; result: string};
type Fn = (...args: (Ptr | number | bigint)[]) => unknown;
interface DenoFFI {
  build: {arch:string};
  dlopen(path: string, symbols: Record<string,Symbol>): {symbols: Record<string,Fn>; close():void};
  UnsafePointer: {of(bytes: Uint8Array<ArrayBuffer>): Ptr; create(p: bigint): Ptr; value(p: Ptr): bigint};
  UnsafePointerView: new (p: object) => {getCString():string};
}
export function load<const C extends Contract>(path:string, contract:C, options:LoadOptions): ExternalLibrary<C> {
  const deno = (globalThis as unknown as {Deno:DenoFFI}).Deno;
  if (!deno) throw new Error("Deno FFI required");
  const v = validateLoad(contract,options,deno.build.arch);
  const word = v.options.profile.wordBytes === 4 ? "i32" : "i64";
  const defs: Record<string,Symbol> = Object.create(null);
  defs.ESInitialize = {parameters:["pointer",word],result:"pointer"};
  defs.ESGetVersion = {parameters:[],result:word};
  defs.ESFreeMem = {parameters:["pointer"],result:"void"};
  defs.ESTerminate = {parameters:[],result:"void"};
  for (const name of Object.keys(v.contract)) defs[name] = {parameters:["pointer",word,"pointer"],result:word};
  const lib = deno.dlopen(path,defs), s = lib.symbols, ptr = deno.UnsafePointer;
  const zero = word === "i32" ? 0 : 0n;
  const t: NativeTransport = {
    pointerBytes:v.pointerBytes,
    address:b => ptr.value(ptr.of(b)),
    initialize:() => ptr.value(s.ESInitialize!(null,zero) as Ptr),
    version:() => s.ESGetVersion!() as number|bigint,
    invoke:(name,argv,argc,retval) => s[name]!(ptr.create(argv),argc,ptr.create(retval)) as number|bigint,
    readCString:p => new deno.UnsafePointerView(ptr.create(p)!).getCString(),
    free:p => { s.ESFreeMem!(ptr.create(p)); },
    terminate:() => { s.ESTerminate!(); },
    close:() => lib.close()
  };
  return ExternalLibrary.connect(t,v.contract,v.options);
}
