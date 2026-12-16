import { validateContract } from "./signature.js";
import type { Contract } from "./signature.js";
/** Emits declarations for the host's actual ExternalObject proxy. No FFI or modern JS in the emitted ES3 source. */
export interface ExtendScriptOptions {
  /** Validate JavaScript-level argument and result types at the host boundary. */
  readonly checked?: boolean;
  readonly expectedVersion?: number;
}
export function generateExtendScript<const C extends Contract>(contract:C, factoryName = "loadExternalLibrary", options: ExtendScriptOptions = {}): {source:string; declarations:string} {
  const c = validateContract(contract);
  if (!/^[A-Za-z][A-Za-z0-9]*$/.test(factoryName) || /^(abstract|boolean|break|byte|case|catch|char|class|const|continue|debugger|default|delete|do|double|else|enum|export|extends|false|final|finally|float|for|function|goto|if|implements|import|in|instanceof|int|interface|long|native|new|null|package|private|protected|public|return|short|static|super|switch|synchronized|this|throw|throws|transient|true|try|typeof|var|void|volatile|while|with)$/.test(factoryName)) throw new TypeError("invalid factory name");
  if (["ExternalObject","Math","TypeError","RangeError","Error","Object","String","Number","Boolean"].includes(factoryName)) throw new TypeError("factory name shadows a runtime global");
  if (options.expectedVersion !== undefined && (!Number.isSafeInteger(options.expectedVersion) || options.expectedVersion < -2147483648 || options.expectedVersion > 2147483647)) throw new RangeError("invalid expected version");
  const type = (s:string) => s === "b" ? "boolean" : s === "s" || s === "script" ? "string" : s === "v" ? "undefined" : s === "a" ? "number | boolean | string | undefined" : "number";
  const decl = Object.entries(c).map(([name,m]) => {
    if (name === "version" || name === "terminate") throw new TypeError("reserved ExternalObject property: " + name);
    // Adobe evaluates SCRIPT results; their type is not necessarily a string.
    const result = m.returns === "script" ? "unknown" : type(m.returns);
    return "  " + name + "(" + [...m.args].map((a,i) => "arg"+i+": "+type(a)).join(", ") + "): "+ result + ";";
  }).join("\n");
  // Preserve native method receiver. The checked form is also ES3; the
  // host still controls signature coercion and evaluation of SCRIPT results.
  const lines = ["function "+factoryName+"(path) {",
    '  if (typeof path !== "string" || !path || path.indexOf("\\x00") >= 0) { throw new TypeError("invalid library path"); }',
    '  var raw = new ExternalObject("lib:" + path);'];
  if (options.expectedVersion !== undefined) {
    lines.push("  if (raw.version !== "+options.expectedVersion+") { raw.terminate(); throw new Error(\"unexpected native library version\"); }");
  }
  if (!options.checked) {
    lines.push("  return raw;", "}");
  } else {
    lines.push("  var closed = false;", "  var api = {version: raw.version};",
      "  function validString(s) {",
      '    if (typeof s !== "string" || s.indexOf("\\x00") >= 0) { return false; }',
      "    for (var i = 0; i < s.length; i++) {",
      "      var c = s.charCodeAt(i);",
      "      if (c >= 55296 && c <= 56319) {",
      "        if (++i >= s.length) { return false; }",
      "        c = s.charCodeAt(i); if (c < 56320 || c > 57343) { return false; }",
      "      } else if (c >= 56320 && c <= 57343) { return false; }",
      "    }", "    return true;", "  }",
      "  api.terminate = function () { if (!closed) { closed = true; raw.terminate(); } };");
    function condition(code:string, v:string):string {
      switch (code) {
        case "b": return 'typeof '+v+' === "boolean"';
        case "s": return "validString("+v+")";
        case "d": return 'typeof '+v+' === "number" && '+v+' >= -2147483648 && '+v+' <= 2147483647 && Math.floor('+v+') === '+v;
        case "u": return 'typeof '+v+' === "number" && '+v+' >= 0 && '+v+' <= 4294967295 && Math.floor('+v+') === '+v;
        case "f": return 'typeof '+v+' === "number"';
        case "v": return 'typeof '+v+' === "undefined"';
        case "a": return '(typeof '+v+' === "undefined" || typeof '+v+' === "boolean" || typeof '+v+' === "number" || validString('+v+'))';
        case "script": return "true";
        default: throw new TypeError("unsupported signature");
      }
    }
    for (const [name,m] of Object.entries(c)) {
      const args = [...m.args].map((_,i)=>"arg"+i);
      const quoted = JSON.stringify(name);
      lines.push("  api["+quoted+"] = function ("+args.join(", ")+") {",
        '    if (closed) { throw new Error("library is closed"); }',
        '    if (arguments.length !== '+args.length+') { throw new RangeError("argument count mismatch"); }');
      for (let i=0;i<args.length;i++) lines.push("    if (!("+condition(m.args[i]!,args[i]!)+")) { throw new TypeError(\"invalid argument "+i+" for "+name+"\"); }");
      lines.push("    var value = raw["+quoted+"]("+args.join(", ")+");");
      if (m.returns !== "script") lines.push("    if (!("+condition(m.returns,"value")+")) { throw new TypeError(\"invalid native result for "+name+"\"); }");
      lines.push("    return value;", "  };");
    }
    lines.push("  return api;", "}");
  }
  const source = lines.join("\n")+"\n";
  const declarations = "declare function "+factoryName+"(path: string): {\n  readonly version: number;\n  terminate(): void;\n"+decl+"\n};\n";
  return {source,declarations};
}
