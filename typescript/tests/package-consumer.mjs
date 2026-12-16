import assert from "node:assert/strict";
import {Value, LONG32, defineABI, ABI_REVISION} from "esabi";
import {generateExtendScript} from "esabi/extendscript";
import contract from "esabi/contract.json" with {type:"json"};
assert.equal(ABI_REVISION,contract.abiRevision);
assert.equal(new Value(LONG32).setI32(42).getI32(),42);
const c=defineABI({addOne:{args:"d",returns:"d"}});
assert.match(generateExtendScript(c).declarations,/addOne/);
for(const adapter of ["bun","deno","node"]) {
  const module=await import("esabi/"+adapter);
  assert.equal(typeof module.load,"function");
}
console.log("ESM package consumer passed");
