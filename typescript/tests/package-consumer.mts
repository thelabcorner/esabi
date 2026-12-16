import {defineABI, LONG32, Value, type ExternalLibrary} from "esabi";
import {load} from "esabi/node";
import {generateExtendScript} from "esabi/extendscript";
const contract=defineABI({addOne:{args:"d",returns:"d"}});
declare const lib:ExternalLibrary<typeof contract>;
const n:number=lib.bind("addOne")(42);
const v:number|undefined=new Value(LONG32).setI32(42).getI32();
// @ts-expect-error package declarations enforce typed args
lib.invoke("addOne","42");
void [n,v,load,generateExtendScript];
