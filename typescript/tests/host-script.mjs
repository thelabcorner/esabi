import {generateExtendScript} from "../../dist/extendscript.js";
import {defineABI} from "../../dist/index.js";
const path=process.argv[2];
if(!path)throw Error("absolute DLL path required");
const c=defineABI({
  add_one:{args:"d",returns:"d"},
  copyString:{args:"s",returns:"s"},
  greeting:{args:"",returns:"s"},
  returnScript:{args:"",returns:"script"},
  allocationBalance:{args:"",returns:"u"}
});
const {source}=generateExtendScript(c,"loadChecked",{checked:true,expectedVersion:1});
const literal=JSON.stringify(path).replace(/[^\x20-\x7e]/g,ch=>"\\u"+ch.charCodeAt(0).toString(16).padStart(4,"0"));
console.log(source+`\n(function () {
    var lib=loadChecked(${literal}), n=0;
    function check(ok,label){if(!ok)throw Error(label);n++;}
    function reject(fn,label){var failed=false;try{fn();}catch(e){failed=true;}check(failed,label);}
    try {
        check(lib.version===1,"version");
        for(var i=0;i<1000;i++){
            check(lib.add_one(i)===i+1,"numeric");
            check(lib.copyString("hello"+i) === "hello"+i,"string");
            check(lib.greeting()==="hello from Rust","owned");
        }
        check(lib.copyString("\\u00e9\\u4e2d\\ud83d\\ude00")==="\\u00e9\\u4e2d\\ud83d\\ude00","unicode");
        check(lib.returnScript()===42,"host evaluates script");
        reject(function(){lib.add_one(1.25);},"fraction rejected");
        reject(function(){lib.add_one();},"arity rejected");
        reject(function(){lib.copyString("a\\x00b");},"NUL rejected");
        reject(function(){lib.copyString("\\ud800");},"unpaired surrogate rejected");
        reject(function(){lib.add_one(2147483647);},"native overflow propagated");
        check(lib.allocationBalance()===0,"zero outstanding owned returns");
    }finally{lib.terminate();lib.terminate();}
    reject(function(){lib.add_one(1);},"closed");
    return "PASS: "+n+" checked ES3 assertions; "+app.name+" "+app.version;
}());`);
