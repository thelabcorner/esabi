// Live Adobe ExtendScript host probe for the Rust-built cdylib.
// Set ESABI_RUST_DLL in the invoking script or environment to an absolute path.
// Does not change the active document or write files.
(function () {
    var path = typeof ESABI_RUST_DLL !== "undefined" ? ESABI_RUST_DLL : $.getenv("ESABI_RUST_DLL");
    if (!path || !(new File(path)).exists) {
        throw new Error("Set ESABI_RUST_DLL to the Rust ExternalObject library");
    }
    var lib = null, passed = 0, failures = [], observations = [];
    function check(ok, label) {
        if (ok) { passed++; }
        else { failures.push(label); }
    }
    function attempt(label, fn, expected) {
        try { check(fn() === expected, label); }
        catch (e) { failures.push(label + ": " + e.number + " " + e.message); }
    }
    function observe(label, fn) {
        try { observations.push(label + "=" + String(fn())); }
        catch (e) { observations.push(label + "=ERROR " + e.number + " " + e.message); }
    }
    function expectError(label, fn, code) {
        try { fn(); failures.push(label + ": returned normally"); }
        catch (e) { check(e.number === code, label + ": expected " + code + ", got " + e.number); }
    }
    for (var cycle = 0; cycle < 3; cycle++) {
        try {
            lib = new ExternalObject("lib:" + new File(path).fsName);
            check(lib.version === 1, "version");
            var baseline = lib.allocationBalance();
            observe("initBalance" + cycle, function () { return baseline; });
            attempt("zero argument", function () { return lib.ping(); }, 42);
            attempt("positive integer", function () { return lib.add_one(41); }, 42);
            attempt("negative integer", function () { return lib.add_one(-43); }, -42);
            attempt("minimum integer", function () { return lib.add_one(-2147483648); }, -2147483647);
            expectError("overflow", function () { return lib.add_one(2147483647); }, 41);
            expectError("fraction", function () { return lib.add_one(1.25); }, 20);
            expectError("missing argument", function () { return lib.add_one(); }, 20);
            attempt("true", function () { return lib.echo(true); }, true);
            attempt("false", function () { return lib.echo(false); }, false);
            attempt("binary64", function () { return lib.echo(1.25); }, 1.25);
            attempt("undefined", function () { return lib.echo(undefined); }, undefined);
            attempt("script result", function () { return lib.returnScript(); }, 42);
            attempt("empty string", function () { return lib.copyString(""); }, "");
            attempt("ASCII string", function () { return lib.copyString("hello"); }, "hello");
            observe("unicode" + cycle, function () { return lib.copyString("\u00e9\u4e2d\ud83d\ude00") === "\u00e9\u4e2d\ud83d\ude00"; });
            observe("tagAny", function () { return lib.tagAny(41); });
            observe("tagSigned", function () { return lib.tagSigned(41); });
            observe("tag_signed", function () { return lib.tag_signed(41); });
            observe("tagUnsigned", function () { return lib.tagUnsigned(41); });
            observe("tagDouble", function () { return lib.tagDouble(41); });
            observe("tagString", function () { return lib.tagString("41"); });
            observe("tagBool", function () { return lib.tagBool(true); });
            observe("addStrict", function () { return lib.addStrict(41); });
            for (var i = 0; i < 1000; i++) {
                attempt("repeated owned string " + i, function () { return lib.greeting(); }, "hello from Rust");
                attempt("repeated numeric call " + i, function () { return lib.add_one(i); }, i + 1);
            }
            check(lib.allocationBalance() === baseline, "returned allocation balance");
        } catch (e) {
            failures.push("cycle " + cycle + ": " + e.number + " " + e.message);
        } finally {
            if (lib !== null) {
                try { lib.terminate(); }
                catch (e) { failures.push("terminate: " + e.number + " " + e.message); }
                lib = null;
            }
        }
    }
    return (failures.length ? "FAIL" : "PASS") + ": " + passed + " checks; host=" + app.name + " " + app.version +
        "; failures=" + failures.length + " [" + failures.slice(0, 20).join("|") + "]; " + observations.join("|");
}());
