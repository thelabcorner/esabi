import { ExternalLibrary } from "../native.js";
import type { LoadOptions, NativeTransport } from "../native.js";
import type { Contract } from "../signature.js";
import { validateLoad } from "./common.js";
type Fn = (...args: (number | bigint | null)[]) => unknown;
interface Koffi {
  load(path:string): {func(name:string,result:string,args:string[]):Fn; unload():void};
  address(bytes: Uint8Array<ArrayBuffer>):bigint;
  decode: {string(pointer:bigint):string};
}
export async function load<const C extends Contract>(path:string, contract:C, options:LoadOptions): Promise<ExternalLibrary<C>> {
  const runtime = globalThis as unknown as {process:{arch:string}};
  const v = validateLoad(contract,options,runtime.process.arch);
  const id = "koffi";
  const mod = await import(id) as {default:Koffi};
  const ffi = mod.default;
  const lib = ffi.load(path), word = v.options.profile.wordBytes === 4 ? "int32_t" : "int64_t";
  let t: NativeTransport;
  try {
    const init = lib.func("ESInitialize","void *",["void *",word]);
    const version = lib.func("ESGetVersion",word,[]);
    const free = lib.func("ESFreeMem","void",["void *"]);
    const terminate = lib.func("ESTerminate","void",[]);
    const methods = new Map<string,Fn>();
    for (const name of Object.keys(v.contract)) methods.set(name,lib.func(name,word,["void *",word,"void *"]));
    const zero = word === "int32_t" ? 0 : 0n;
    t = {
      pointerBytes:v.pointerBytes,
      address:b => ffi.address(b),
      initialize:() => (init(null,zero) as bigint|null) ?? 0n,
      version:() => version() as number|bigint,
      invoke:(name,argv,argc,retval) => methods.get(name)!(argv === 0n ? null : argv,argc,retval) as number|bigint,
      readCString:p => ffi.decode.string(p),
      free:p => { free(p); },
      terminate:() => { terminate(); },
      close:() => lib.unload()
    };
  } catch(e) { lib.unload(); throw e; }
  return ExternalLibrary.connect(t,v.contract,v.options);
}
