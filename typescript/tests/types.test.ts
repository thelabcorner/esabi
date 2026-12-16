import { defineABI, ExternalLibrary, LONG32 } from "../index.js";
import {load} from "../adapters/bun.js";
const contract = defineABI({ addOne:{args:"d",returns:"d"}, echo:{args:"s",returns:"s"}, test:{args:"bsu",returns:"v"} });
declare const lib: ExternalLibrary<typeof contract>;
const a: number = lib.invoke("addOne", 41);
const b: string = lib.invoke("echo","hello");
const c: undefined = lib.invoke("test",true,"hello",42);
// @ts-expect-error wrong type
lib.invoke("addOne","41");
// @ts-expect-error wrong arity
lib.invoke("test",true,"hello");
// @ts-expect-error undeclared method
lib.invoke("unknown");
// @ts-expect-error invalid signature
defineABI({ bad:{args:"x",returns:"d"} });
// @ts-expect-error invalid result
defineABI({ bad:{args:"d",returns:"z"} });
void load("fixture.dll",contract,{profile:LONG32,metadataOwnership:"borrowed"});
void [a,b,c];

const add = lib.bind("addOne");
const result: number = add(1);
// @ts-expect-error binding preserves the parameter types
add("one");
// @ts-expect-error cannot bind an unknown method
lib.bind("unknown");
void result;
