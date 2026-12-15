(function () {
    "use strict";

    /*
     * Name Hunter for Endcord (EXPERIMENTAL, v0.2.1)
     *
     * Suggests usernames and checks them against Discord using Discord's own
     * request module (your token is never read or sent by this plugin).
     *
     * - Tap "Check" to check one name at a time (safe pace).
     * - Optional AUTO-RUN: checks names on a timer. Discord can see this and it
     *   can get the account limited or banned. Off by default, you must opt in.
     * - "All combos" walks every 2, 3 or 4 character name, either in order
     *   (aaa, aab, ...) or in random order (whf, 9gy, ...), visiting each name
     *   once and remembering where you stopped.
     *
     * Open: slash command /name-hunter or Endcord > Plugins > Name Hunter > Settings
     */

    var NAME = "Name Hunter";
    var VERSION = "0.2.1";

    var vd = vendetta;
    var metro = vd.metro;
    var common = metro.common;
    var React = common.React;
    var RN = common.ReactNative;
    var h = React.createElement;
    var View = RN.View, Text = RN.Text, Pressable = RN.Pressable, ScrollView = RN.ScrollView,
        TextInput = RN.TextInput, Switch = RN.Switch;
    var S = vd.plugin.storage;
    var log = vd.logger;

    var C = {
        bg: "#1e1f22", card: "#2b2d31", card2: "#313338", line: "#3f4147",
        text: "#f2f3f5", muted: "#b5bac1", faint: "#80848e",
        brand: "#5865f2", green: "#23a55a", red: "#da373c", neutral: "#4e5058", amber: "#f0b232",
    };

    var MIN_GAP_MS = 4000;      // minimum time between two checks, manual or auto
    var MAX_RESULTS = 40;
    var MAX_FOUND = 300;
    var LETTERS = "abcdefghijklmnopqrstuvwxyz";
    var DIGITS = "0123456789";
    var ALNUM = LETTERS + DIGITS;
    var CHARSETS = { az: LETTERS, alnum: ALNUM, full: ALNUM + "_." };
    var GAPS = [8, 15, 30, 60];          // auto-run seconds between checks
    var CAPS = [50, 200, 500, 1000];     // auto-run checks per run

    var MODES = [
        { value: "l3", label: "3 letters" },
        { value: "c3", label: "3 chars" },
        { value: "words", label: "Words" },
        { value: "mine", label: "Mine" },
        { value: "seq", label: "All combos" },
    ];

    var WORDS = ("void nova ashen hex ghoul grim moth lore vex onyx wraith noir haze fable rune omen ember dusk husk myth " +
        "sable lurk pyre wisp crypt bane thorn sigil rift glint gloom frost shade spire eclipse lunar solar cinder azure " +
        "velvet opal jade coven relic daze blitz flux zenith vapor pixel glitch cipher phantom spectre mirage aurora cosmo " +
        "stellar halo angel demon reaper blade dagger raven crow wolf fox lynx viper cobra drake wyrm hydra kraken titan " +
        "atlas apex prime alpha omega sigma delta echo pulse surge spark flare blaze inferno storm thunder tempest gale " +
        "mist fog smoke ash coal iron steel chrome neon lumen prism quartz amber coral pearl ivory ebony oath vow fate " +
        "karma zen koi ronin ninja shogun samurai katana oni kitsune yokai tengu hollow veil wrath rogue ghost shadow " +
        "specter banshee lich necro abyss chasm cavern grave tomb ruin shard glass mirror enigma riddle " +
        "puzzle sphinx oracle seer mystic sage druid witch hexer charm curse glyph totem idol " +
        "whisper murmur hush silence static noise signal beacon flicker candle lantern torch inkwell quill " +
        "satin silk lace thistle nettle hemlock nightshade belladonna foxglove lotus orchid iris lily poppy").split(" ");

    var ST = {
        mode: "l3", current: "", busy: false, last: 0, blockedUntil: 0,
        seen: {}, results: [], checked: 0,
    };
    var AUTO = { on: false, count: 0, errs: 0, timer: null, note: "" };
    var listeners = [];
    var unpatches = [];

    // ================================================================
    // Helpers
    // ================================================================

    function toast(t) { try { vd.ui.toasts.showToast(String(t)); } catch (e) { } }
    function errText(e) { return e && e.message ? String(e.message) : String(e); }
    function rnd(n) { return Math.floor(Math.random() * n); }

    function randomFrom(chars, len) {
        var out = "";
        for (var i = 0; i < len; i++) out += chars.charAt(rnd(chars.length));
        return out;
    }

    function clean(w) { return String(w || "").toLowerCase().replace(/[^a-z0-9_.]/g, ""); }
    function valid(n) { return /^[a-z0-9_.]{2,32}$/.test(n) && n.indexOf("..") === -1; }
    function fmt(n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ","); }

    function fmtDur(sec) {
        if (sec < 90) return Math.round(sec) + " seconds";
        if (sec < 5400) return Math.round(sec / 60) + " minutes";
        if (sec < 129600) return Math.round(sec / 3600) + " hours";
        return Math.round(sec / 86400) + " days";
    }

    function store(key, fallback) { try { var v = S[key]; return v === undefined ? fallback : v; } catch (e) { return fallback; } }
    function put(key, val) { try { S[key] = val; } catch (e) { } }

    function customWords() {
        var raw = String(store("custom", ""));
        var seen = {}, out = [];
        raw.split(/[\s,;]+/).forEach(function (w) {
            var c = clean(w);
            if (valid(c) && !seen[c]) { seen[c] = 1; out.push(c); }
        });
        return out;
    }

    function foundList() {
        var f = store("found", []);
        return Array.isArray(f) ? f.slice() : [];
    }

    function subscribe(fn) {
        listeners.push(fn);
        return function () { var i = listeners.indexOf(fn); if (i !== -1) listeners.splice(i, 1); };
    }

    function changed() {
        listeners.slice().forEach(function (fn) { try { fn(); } catch (e) { } });
    }

    function useUpdates() {
        var st = React.useState(0);
        React.useEffect(function () { return subscribe(function () { st[1](function (x) { return x + 1; }); }); }, []);
    }

    function restApi() {
        try {
            var m = metro.findByProps("getAPIBaseURL", "post");
            return m && typeof m.post === "function" ? m : null;
        } catch (e) { return null; }
    }

    // ================================================================
    // "All combos": every name of 2, 3 or 4 characters, in order
    // ================================================================

    function seqSet() { var v = store("seqSet", "alnum"); return CHARSETS[v] ? v : "alnum"; }

    function seqLens() {
        var a = store("seqLens", [3]);
        a = Array.isArray(a) ? a.filter(function (x) { return x === 2 || x === 3 || x === 4; }) : [];
        a = a.slice().sort();
        return a.length ? a : [3];
    }

    function seqCfg() { return seqLens().join(",") + "|" + seqSet(); }

    function seqPos() {
        var cfg = seqCfg();
        var m = store("seqPos", {});
        var p = m && m[cfg] ? m[cfg] : { li: 0, idx: 0 };
        return { cfg: cfg, li: p.li || 0, idx: p.idx || 0 };
    }

    function seqSave(p) {
        var m = store("seqPos", {});
        var copy = {};
        Object.keys(m || {}).forEach(function (k) { copy[k] = m[k]; });
        copy[p.cfg] = { li: p.li, idx: p.idx };
        put("seqPos", copy);
    }

    function nameAt(idx, len, chars) {
        var out = "", base = chars.length;
        for (var k = 0; k < len; k++) { out = chars.charAt(idx % base) + out; idx = Math.floor(idx / base); }
        return out;
    }

    function seqTotal() {
        var base = CHARSETS[seqSet()].length, t = 0;
        seqLens().forEach(function (l) { t += Math.pow(base, l); });
        return t;
    }

    function seqDone() {
        if (seqOrder() === "random") return rndState(seqTotal()).k;
        var p = seqPos(), lens = seqLens(), base = CHARSETS[seqSet()].length, d = 0;
        for (var i = 0; i < p.li && i < lens.length; i++) d += Math.pow(base, lens[i]);
        return d + p.idx;
    }

    function seqOrder() { return store("seqOrder", "ordered") === "random" ? "random" : "ordered"; }

    function gcd(a, b) { while (b) { var t = a % b; a = b; b = t; } return a; }

    // Random order without repeats and without storing the names:
    // index = (a * k + c) mod total visits every index exactly once when gcd(a, total) = 1.
    function rndState(total) {
        var cfg = seqCfg();
        var m = store("seqRnd", {});
        var s = m && m[cfg];
        if (!s || s.n !== total) {
            var a = Math.floor(total / 3) + rnd(Math.max(1, Math.floor(total / 2)));
            while (gcd(a, total) !== 1) a++;
            s = { n: total, a: a, c: rnd(total), k: 0 };
        }
        return { cfg: cfg, n: s.n, a: s.a, c: s.c, k: s.k || 0 };
    }

    function rndSave(s) {
        var m = store("seqRnd", {});
        var copy = {};
        Object.keys(m || {}).forEach(function (k) { copy[k] = m[k]; });
        copy[s.cfg] = { n: s.n, a: s.a, c: s.c, k: s.k };
        put("seqRnd", copy);
    }

    function nextSeqRandom() {
        var total = seqTotal(), lens = seqLens(), chars = CHARSETS[seqSet()], base = chars.length;
        var s = rndState(total);
        for (var guard = 0; guard < 20000; guard++) {
            if (s.k >= total) { rndSave(s); return ""; }
            var g = (s.a * s.k + s.c) % total;
            s.k++;
            var li = 0;
            while (li < lens.length - 1 && g >= Math.pow(base, lens[li])) { g -= Math.pow(base, lens[li]); li++; }
            var name = nameAt(g, lens[li], chars);
            if (valid(name)) { rndSave(s); return name; }
        }
        rndSave(s);
        return "";
    }

    function nextSeq() {
        if (seqOrder() === "random") return nextSeqRandom();
        var p = seqPos(), lens = seqLens(), chars = CHARSETS[seqSet()];
        for (var guard = 0; guard < 20000; guard++) {
            if (p.li >= lens.length) { seqSave(p); return ""; }
            var len = lens[p.li], total = Math.pow(chars.length, len);
            if (p.idx >= total) { p.li++; p.idx = 0; continue; }
            var name = nameAt(p.idx, len, chars);
            p.idx++;
            if (valid(name)) { seqSave(p); return name; }
        }
        seqSave(p);
        return "";
    }

    // Give the unused suggestion back when leaving "All combos"
    function seqUnget() {
        if (seqOrder() === "random") {
            var r = rndState(seqTotal());
            if (r.k > 0) { r.k--; rndSave(r); }
            return;
        }
        var p = seqPos();
        if (p.idx > 0) { p.idx--; seqSave(p); }
    }

    // ================================================================
    // Candidates
    // ================================================================

    function candidateFor(mode) {
        if (mode === "seq") return nextSeq();
        if (mode === "mine") {
            var mine = customWords();
            for (var i = 0; i < mine.length; i++) if (!ST.seen[mine[i]]) return mine[i];
            return "";
        }
        for (var t = 0; t < 80; t++) {
            var c = mode === "l3" ? randomFrom(LETTERS, 3)
                : mode === "c3" ? randomFrom(ALNUM, 3)
                : WORDS[rnd(WORDS.length)];
            if (!ST.seen[c]) return c;
        }
        return "";
    }

    function advance() {
        ST.current = candidateFor(ST.mode);
        changed();
    }

    function setMode(m) {
        if (m === ST.mode) return;
        if (ST.mode === "seq" && ST.current) seqUnget();
        ST.mode = m;
        advance();
    }

    function skip() {
        if (ST.current) ST.seen[ST.current] = 1;
        advance();
    }

    // ================================================================
    // Checking
    // ================================================================

    function record(name, status, note) {
        ST.seen[name] = 1;
        ST.results.unshift({ name: name, status: status, note: note || "" });
        if (ST.results.length > MAX_RESULTS) ST.results.length = MAX_RESULTS;
        if (status === "available") {
            var f = foundList();
            if (f.indexOf(name) === -1) {
                f.unshift(name);
                if (f.length > MAX_FOUND) f.length = MAX_FOUND;
                put("found", f);
            }
            toast(name + " looks available");
        }
    }

    // Resolves to: "sent", "invalid", "error", "limited", "blocked", "none", "skipped"
    function doCheck() {
        if (ST.busy) return Promise.resolve("skipped");
        var name = ST.current;
        if (!name) { toast("Nothing to check. Pick a source first."); return Promise.resolve("none"); }
        if (!valid(name)) { record(name, "invalid", "not a valid username"); advance(); return Promise.resolve("invalid"); }

        var now = Date.now();
        if (now < ST.blockedUntil) {
            toast("Discord asked us to slow down. Wait " + Math.ceil((ST.blockedUntil - now) / 1000) + "s.");
            return Promise.resolve("blocked");
        }
        var wait = ST.last + MIN_GAP_MS - now;
        if (wait > 0) { toast("Wait " + Math.ceil(wait / 1000) + "s between checks"); return Promise.resolve("skipped"); }

        var api = restApi();
        if (!api) { toast("Discord's request module was not found. Open Status."); return Promise.resolve("error"); }

        ST.busy = true;
        ST.last = now;
        ST.checked++;
        changed();

        var outcome = "sent";
        var p;
        try {
            p = api.post({ url: "/users/@me/pomelo-attempt", body: { username: name } });
        } catch (e) {
            ST.busy = false;
            toast("Check failed: " + errText(e));
            changed();
            return Promise.resolve("error");
        }
        return Promise.resolve(p).then(function (r) {
            var taken = r && r.body ? r.body.taken : undefined;
            if (taken === true) record(name, "taken");
            else if (taken === false) record(name, "available");
            else { record(name, "invalid", "unexpected answer"); outcome = "error"; }
        }).catch(function (e) {
            var b = e && e.body;
            if (e && e.status === 429) {
                var secs = Number((b && b.retry_after) || 30);
                ST.blockedUntil = Date.now() + secs * 1000;
                outcome = "limited";
                toast("Rate limited. Pausing for " + Math.ceil(secs) + "s.");
            } else if (e && e.status >= 400 && e.status < 500 && b && b.message) {
                record(name, "invalid", b.message);
                outcome = "invalid";
            } else {
                record(name, "invalid", errText(e));
                outcome = "error";
            }
        }).then(function () {
            ST.busy = false;
            if (outcome !== "limited") advance(); else changed();
            return outcome;
        });
    }

    // ================================================================
    // Auto-run (opt-in, can get the account banned)
    // ================================================================

    function autoAllowed() { return store("autoOk", false) === true; }
    function autoGap() { var g = store("autoGap", 15); return GAPS.indexOf(g) !== -1 ? g : 15; }
    function autoCap() { var c = store("autoCap", 200); return CAPS.indexOf(c) !== -1 ? c : 200; }

    function autoStop(why) {
        AUTO.on = false;
        if (AUTO.timer) clearTimeout(AUTO.timer);
        AUTO.timer = null;
        AUTO.note = why || "";
        if (why) toast("Auto-run stopped: " + why);
        changed();
    }

    function autoStep() {
        if (!AUTO.on) return;
        if (AUTO.count >= autoCap()) { autoStop("reached the limit of " + autoCap() + " checks"); return; }
        if (!ST.current) { autoStop("no names left in this source"); return; }
        AUTO.count++;
        changed();
        doCheck().then(function (o) {
            if (!AUTO.on) return;
            if (o === "limited" || o === "blocked") { autoStop("Discord rate limited this account"); return; }
            if (o === "none") { autoStop("no names left in this source"); return; }
            if (o === "error") { AUTO.errs++; if (AUTO.errs >= 3) { autoStop("3 errors in a row"); return; } }
            else if (o === "sent" || o === "invalid") AUTO.errs = 0;
            AUTO.timer = setTimeout(autoStep, autoGap() * 1000);
        });
    }

    function autoStart() {
        if (!autoAllowed()) { toast("Turn on auto-run first."); return; }
        if (!restApi()) { toast("Discord's request module was not found. Open Status."); return; }
        if (AUTO.on) return;
        AUTO.on = true; AUTO.count = 0; AUTO.errs = 0; AUTO.note = "";
        changed();
        autoStep();
    }

    function askAutoOk(next) {
        if (!next) { autoStop(""); put("autoOk", false); changed(); return; }
        try {
            vd.ui.alerts.showConfirmationAlert({
                title: "Auto-run can get this account banned",
                content: "Auto-run sends a username check to Discord every few seconds. Discord can see this, and automated requests on a user account break Discord's rules. The account you run it on can be limited or banned. Use an account you can afford to lose.",
                confirmText: "I understand",
                confirmColor: "red",
                cancelText: "Cancel",
                onConfirm: function () { put("autoOk", true); changed(); },
            });
        } catch (e) { toast("Could not open the confirmation: " + errText(e)); }
    }

    // ================================================================
    // Report
    // ================================================================

    function scanModules() {
        var out = [];
        var mods = metro.modules || {};
        Object.keys(mods).forEach(function (k) {
            if (out.length >= 40) return;
            var m = mods[k];
            var fp = m && m.__filePath;
            if (typeof fp !== "string" || !/unique_?usernames|pomelo/i.test(fp)) return;
            var keys = [];
            try {
                var ex = m.publicModule && m.publicModule.exports;
                if (ex && (typeof ex === "object" || typeof ex === "function")) keys = Object.keys(ex).slice(0, 12);
            } catch (e) { }
            out.push(fp + (keys.length ? "  [" + keys.join(", ") + "]" : ""));
        });
        return out;
    }

    function buildReport() {
        return [
            NAME + " " + VERSION,
            "request module: " + (restApi() ? "found" : "NOT FOUND"),
            "checked this session: " + ST.checked,
            "mode: " + ST.mode + " (" + seqCfg() + ", " + seqOrder() + ")",
            "auto-run: " + (AUTO.on ? "running" : "off") + (AUTO.note ? " (" + AUTO.note + ")" : ""),
            "", "username modules:",
        ].concat(scanModules()).join("\n");
    }

    // ================================================================
    // UI
    // ================================================================

    function Card(p) {
        return h(View, { style: [{ backgroundColor: C.card, borderRadius: 14, padding: 14, marginBottom: 12 }, p.style] }, p.children);
    }

    function Label(p) {
        return h(Text, { style: { color: C.faint, fontSize: 12, fontWeight: "800", letterSpacing: 0.6, marginBottom: 8 } }, String(p.children).toUpperCase());
    }

    function Btn(p) {
        var bg = p.kind === "ghost" ? C.neutral : p.kind === "danger" ? C.red : C.brand;
        return h(Pressable, {
            onPress: p.disabled ? null : p.onPress,
            style: function (st) {
                return [{ backgroundColor: bg, opacity: p.disabled ? 0.45 : st.pressed ? 0.8 : 1, borderRadius: 10, paddingVertical: 11, paddingHorizontal: 14, alignItems: "center" }, p.style];
            },
        }, h(Text, { style: { color: "#fff", fontWeight: "700", fontSize: 14 } }, p.label));
    }

    function Segments(p) {
        return h(View, { style: { flexDirection: "row", backgroundColor: C.bg, borderRadius: 10, padding: 3, marginBottom: 10 } },
            p.options.map(function (o) {
                var on = o.value === p.value;
                return h(Pressable, {
                    key: String(o.value), onPress: function () { p.onChange(o.value); },
                    style: { flex: 1, paddingVertical: 8, borderRadius: 8, alignItems: "center", backgroundColor: on ? C.card2 : "transparent" },
                }, h(Text, { style: { color: on ? C.text : C.muted, fontWeight: on ? "800" : "600", fontSize: 12 } }, o.label));
            }));
    }

    function dotColor(s) { return s === "available" ? C.green : s === "taken" ? C.red : C.neutral; }

    function toggleLen(l) {
        var a = seqLens();
        var i = a.indexOf(l);
        if (i === -1) a.push(l); else if (a.length > 1) a.splice(i, 1);
        put("seqLens", a.sort());
        if (ST.mode === "seq") { if (ST.current) seqUnget(); advance(); } else changed();
    }

    function setSeqOrder(v) {
        if (v === seqOrder()) return;
        if (ST.mode === "seq" && ST.current) seqUnget();
        put("seqOrder", v);
        if (ST.mode === "seq") advance(); else changed();
    }

    function setSeqSet(v) {
        put("seqSet", v);
        if (ST.mode === "seq") { if (ST.current) seqUnget(); advance(); } else changed();
    }

    function SeqCard() {
        var lens = seqLens();
        var total = seqTotal(), done = seqDone();
        var left = Math.max(0, total - done);
        var gap = AUTO.on || autoAllowed() ? autoGap() : 15;
        return h(View, null,
            h(Segments, {
                options: [{ value: "ordered", label: "In order (aaa, aab)" }, { value: "random", label: "Random (whf, 9gy)" }],
                value: seqOrder(), onChange: setSeqOrder,
            }),
            h(Segments, {
                options: [{ value: "az", label: "a-z" }, { value: "alnum", label: "a-z 0-9" }, { value: "full", label: "+ _ ." }],
                value: seqSet(), onChange: setSeqSet,
            }),
            h(View, { style: { flexDirection: "row", marginBottom: 10 } },
                [2, 3, 4].map(function (l) {
                    var on = lens.indexOf(l) !== -1;
                    return h(Pressable, {
                        key: "len" + l, onPress: function () { toggleLen(l); },
                        style: { flex: 1, marginRight: l === 4 ? 0 : 8, paddingVertical: 9, borderRadius: 8, alignItems: "center", backgroundColor: on ? C.brand : C.bg },
                    }, h(Text, { style: { color: on ? "#fff" : C.muted, fontWeight: "800" } }, l + " chars"));
                })),
            h(Text, { style: { color: C.muted, fontSize: 12 } },
                fmt(total) + " names in this set. Done: " + fmt(done) + ". Left: " + fmt(left) + "."),
            h(Text, { style: { color: C.faint, fontSize: 11, marginTop: 4 } },
                "At one check every " + gap + "s the rest would take about " + fmtDur(left * gap) + ". Almost all short names are already taken, so expect very few hits."),
            h(Btn, {
                label: "Restart this set from the beginning", kind: "ghost", style: { marginTop: 10 },
                onPress: function () {
                    var key = seqOrder() === "random" ? "seqRnd" : "seqPos";
                    var m = store(key, {}), copy = {};
                    Object.keys(m || {}).forEach(function (k) { if (k !== seqCfg()) copy[k] = m[k]; });
                    put(key, copy);
                    if (ST.mode === "seq") advance(); else changed();
                },
            }));
    }

    function AutoCard() {
        var allowed = autoAllowed();
        return h(Card, { style: { borderWidth: 1, borderColor: allowed ? C.amber : C.line } },
            h(Label, null, "Auto-run (can get you banned)"),
            h(Text, { style: { color: C.muted, fontSize: 12, marginBottom: 10 } },
                "Checks names on a timer without you tapping. Discord can see this and it can get the account limited or banned. It cannot be hidden. Use an account you can afford to lose."),
            h(View, { style: { flexDirection: "row", alignItems: "center", marginBottom: allowed ? 10 : 0 } },
                h(Text, { style: { color: C.text, fontWeight: "600", flex: 1, paddingRight: 10 } }, "I understand, allow auto-run"),
                h(Switch, { value: allowed, onValueChange: askAutoOk, trackColor: { true: C.amber, false: C.neutral }, thumbColor: "#fff" })),
            allowed ? h(View, null,
                h(Text, { style: { color: C.faint, fontSize: 11, marginBottom: 4 } }, "Seconds between checks"),
                h(Segments, { options: GAPS.map(function (g) { return { value: g, label: g + "s" }; }), value: autoGap(), onChange: function (v) { put("autoGap", v); changed(); } }),
                h(Text, { style: { color: C.faint, fontSize: 11, marginBottom: 4 } }, "Stop after this many checks"),
                h(Segments, { options: CAPS.map(function (c) { return { value: c, label: String(c) }; }), value: autoCap(), onChange: function (v) { put("autoCap", v); changed(); } }),
                h(Btn, {
                    label: AUTO.on ? "Stop auto-run" : "Start auto-run", kind: AUTO.on ? "danger" : "primary",
                    onPress: function () { if (AUTO.on) autoStop("stopped by you"); else autoStart(); },
                }),
                h(Text, { style: { color: AUTO.on ? C.amber : C.faint, fontSize: 11, marginTop: 8, textAlign: "center" } },
                    AUTO.on ? "Running: " + AUTO.count + " of " + autoCap() + " checks" : (AUTO.note ? "Last run stopped: " + AUTO.note : "Stops by itself if Discord rate limits you or on repeated errors."))) : null);
    }

    function Menu() {
        useUpdates();
        var api = restApi();
        var found = foundList();
        var blocked = Date.now() < ST.blockedUntil;
        if (!ST.current && !AUTO.on) ST.current = candidateFor(ST.mode);

        return h(View, { style: { padding: 14 } },
            h(View, { style: { backgroundColor: C.brand, borderRadius: 16, padding: 16, marginBottom: 12 } },
                h(Text, { style: { color: "#fff", fontSize: 22, fontWeight: "900" } }, "Name Hunter"),
                h(Text, { style: { color: "rgba(255,255,255,0.85)", marginTop: 4, fontSize: 13 } }, "Suggests names and checks them against Discord. Tap Check, or opt in to auto-run below.")),

            h(Card, null,
                h(Label, null, "Source"),
                h(Segments, { options: MODES, value: ST.mode, onChange: setMode }),
                ST.mode === "seq" ? h(SeqCard, null) : null,
                ST.mode === "mine" ? h(View, null,
                    h(TextInput, {
                        value: String(store("custom", "")),
                        onChangeText: function (v) { put("custom", v); ST.seen = {}; advance(); },
                        placeholder: "Your words, separated by spaces or commas",
                        placeholderTextColor: C.faint, autoCapitalize: "none", autoCorrect: false, multiline: true,
                        style: { color: C.text, backgroundColor: C.bg, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 9, minHeight: 70 },
                    }),
                    h(Text, { style: { color: C.faint, fontSize: 11, marginTop: 6 } }, customWords().length + " usable names. Allowed: a-z, 0-9, _ and . (2 to 32 characters).")) : null),

            h(Card, null,
                h(Label, null, "Next name"),
                h(Text, { style: { color: C.text, fontSize: 34, fontWeight: "900", textAlign: "center", marginVertical: 10 } }, ST.current || "nothing left"),
                h(View, { style: { flexDirection: "row" } },
                    h(Btn, { label: ST.busy ? "Checking ..." : "Check", style: { flex: 2 }, disabled: ST.busy || !ST.current || AUTO.on, onPress: function () { doCheck(); } }),
                    h(Btn, { label: "Skip", kind: "ghost", style: { flex: 1, marginLeft: 8 }, disabled: AUTO.on, onPress: skip })),
                h(Text, { style: { color: blocked ? C.red : C.faint, fontSize: 11, marginTop: 8, textAlign: "center" } },
                    blocked ? "Rate limited by Discord. Try again in a bit." : "Checked this session: " + ST.checked + ". Checks are at least " + (MIN_GAP_MS / 1000) + "s apart.")),

            h(AutoCard, null),

            h(Card, null,
                h(Label, null, "Results"),
                ST.results.length === 0 ? h(Text, { style: { color: C.muted } }, "Nothing checked yet.")
                    : ST.results.slice(0, 12).map(function (r, i) {
                        return h(View, { key: r.name + i, style: { flexDirection: "row", alignItems: "center", paddingVertical: 5 } },
                            h(View, { style: { width: 10, height: 10, borderRadius: 5, backgroundColor: dotColor(r.status), marginRight: 10 } }),
                            h(Text, { style: { color: C.text, fontWeight: "700", flex: 1 } }, r.name),
                            h(Text, { style: { color: C.faint, fontSize: 12 } }, r.status + (r.note ? ": " + r.note : "")));
                    })),

            h(Card, null,
                h(Label, null, "Found (" + found.length + ")"),
                found.length === 0 ? h(Text, { style: { color: C.muted } }, "Names that come back available are saved here.")
                    : h(View, null,
                        h(Text, { style: { color: C.text, lineHeight: 22 } }, found.slice(0, 40).join("   ")),
                        h(View, { style: { flexDirection: "row", marginTop: 10 } },
                            h(Btn, {
                                label: "Copy all", style: { flex: 1 },
                                onPress: function () { try { common.clipboard.setString(found.join("\n")); toast("Copied " + found.length + " names"); } catch (e) { toast("Copy failed"); } },
                            }),
                            h(Btn, {
                                label: "Clear", kind: "danger", style: { flex: 1, marginLeft: 8 },
                                onPress: function () {
                                    vd.ui.alerts.showConfirmationAlert({
                                        title: "Clear found names?", content: "This removes all " + found.length + " saved names.",
                                        confirmText: "Clear", confirmColor: "red", cancelText: "Cancel",
                                        onConfirm: function () { put("found", []); changed(); },
                                    });
                                },
                            })))),

            h(Card, null,
                h(Label, null, "Status"),
                h(View, { style: { flexDirection: "row", alignItems: "center" } },
                    h(View, { style: { width: 10, height: 10, borderRadius: 5, backgroundColor: api ? C.green : C.red, marginRight: 10 } }),
                    h(Text, { style: { color: C.text, flex: 1 } }, api ? "Discord request module found" : "Discord request module not found")),
                h(View, { style: { flexDirection: "row", marginTop: 10 } },
                    h(Btn, { label: "Copy report", kind: "ghost", style: { flex: 1 }, onPress: function () { try { common.clipboard.setString(buildReport()); toast("Report copied"); } catch (e) { toast("Copy failed"); } } }))),

            h(Text, { style: { color: C.faint, fontSize: 11, textAlign: "center", marginBottom: 12 } },
                NAME + " " + VERSION + " (experimental). Availability can change by the time you try to claim a name."));
    }

    function SettingsPage() {
        return h(ScrollView, { style: { flex: 1 }, keyboardShouldPersistTaps: "handled" }, h(Menu, null));
    }

    function openMenu() {
        try {
            vd.ui.alerts.showConfirmationAlert({
                title: NAME,
                content: h(ScrollView, { style: { maxHeight: 560 }, keyboardShouldPersistTaps: "handled", nestedScrollEnabled: true }, h(Menu, null)),
                confirmText: "Done",
                onConfirm: function () { },
            });
        } catch (e) {
            toast("Could not open the menu: " + errText(e));
        }
    }

    // ================================================================
    // Start / stop
    // ================================================================

    return {
        onLoad: function () {
            try {
                unpatches.push(vd.commands.registerCommand({
                    name: "name-hunter", displayName: "name-hunter",
                    description: "Suggest and check usernames",
                    displayDescription: "Suggest and check usernames",
                    options: [], applicationId: "-1", inputType: 1, type: 1,
                    execute: function () { openMenu(); return null; },
                }));
            } catch (e) {
                log.warn(NAME + ": slash command failed", e);
            }
            advance();
        },

        onUnload: function () {
            autoStop("");
            unpatches.splice(0).forEach(function (u) { try { u(); } catch (e) { } });
            listeners.length = 0;
        },

        settings: SettingsPage,
    };
})()
