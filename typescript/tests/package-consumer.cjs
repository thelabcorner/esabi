const assert = require("node:assert/strict");
const {Value,LONG32}=require("esabi");
const {generateExtendScript}=require("esabi/extendscript");
assert.equal(new Value(LONG32).setI32(42).getI32(),42);
assert.equal(typeof generateExtendScript,"function");
assert.equal(require("esabi/contract.json").abiRevision,1);
assert.equal(typeof require("esabi/node").load,"function");
console.log("CommonJS package consumer passed");
