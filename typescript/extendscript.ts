import { validateContract } from "./signature.js";
import type { Contract } from "./signature.js";
/** Emits declarations for the host's actual ExternalObject proxy. No FFI or modern JS in the emitted ES3 source. */
export function generateExtendScript<const C extends Contract>(contract:C, factoryName = "loadExternalLibrary"): {source:string; declarations:string} {
  const c = validateContract(contract);
  if (!/^[A-Za-z][A-Za-z0-9]*$/.test(factoryName) || /^(abstract|boolean|break|byte|case|catch|char|class|const|continue|debugger|default|delete|do|double|else|enum|export|extends|false|final|finally|float|for|function|goto|if|implements|import|in|instanceof|int|interface|long|native|new|null|package|private|protected|public|return|short|static|super|switch|synchronized|this|throw|throws|transient|true|try|typeof|var|void|volatile|while|with)$/.test(factoryName)) throw new TypeError("invalid factory name");
  const type = (s:string) => s === "b" ? "boolean" : s === "s" || s === "script" ? "string" : s === "v" ? "undefined" : s === "a" ? "number | boolean | string | undefined" : "number";
  const decl = Object.entries(c).map(([name,m]) => {
    // Adobe evaluates SCRIPT results; their type is not necessarily a string.
    const result = m.returns === "script" ? "unknown" : type(m.returns);
    return "  " + name + "(" + [...m.args].map((a,i) => "arg"+i+": "+type(a)).join(", ") + "): "+ result + ";";
  }).join("\n");
  // Preserve native method dispatch/this and leave host coercion to ExternalObject.
  const source = "function "+factoryName+"(path) {\n  return new ExternalObject(\"lib:\" + path);\n}\n";
  const declarations = "declare function "+factoryName+"(path: string): {\n  readonly version: number;\n  terminate(): void;\n"+decl+"\n};\n";
  return {source,declarations};
}
