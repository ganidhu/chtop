"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.openOverlay = openOverlay;
exports.handleKey = handleKey;
/** The character a key types, or the key's name. */
function keyName(event) {
    if (event.key === "space" || event.key === " ")
        return "space";
    if (event.text && [...event.text].length === 1 && event.text > " " && event.text !== "\x7f")
        return event.text;
    return event.key.length === 1 && event.mods.shift ? event.key.toUpperCase() : event.key;
}
/** Opens an overlay, or does the best the main screen can without it. */
function openOverlay({ store, hooks }, kind) {
    // Help has a built-in version in the view.
    if (hooks.slots?.[kind] || kind === "help")
        store.openOverlay(kind);
    else if (kind === "signal")
        store.askKill();
    else
        store.notify(`${kind} is not available in this build`);
}
/** Handles one key for the main screen. Returns whether it was used. */
function handleKey(event, context) {
    const { store, hooks, quit } = context;
    if (event.kind === "release")
        return false;
    const { ctrl, alt, super: meta } = event.mods;
    if (ctrl && event.key === "c")
        return quit(), true;
    if (hooks.onKey?.(event))
        return true;
    const key = keyName(event);
    const state = store.get();
    if (state.overlay) {
        // An overlay that handles keys itself consumed this one in onKey already.
        if (key === "escape" || key === "q" || key === "f10")
            store.closeOverlay();
        return true;
    }
    if (state.prompt && promptKey(event, key, store))
        return true;
    if (ctrl || alt || meta)
        return false;
    switch (key) {
        case "q":
        case "f10":
            return quit(), true;
        case "escape":
            // First clears what is narrowing the table, as a way back out of it.
            if (state.filter)
                return store.setFilter(""), true;
            if (state.user && state.user !== store.options.user)
                return store.setUser(store.options.user), true;
            return quit(), true;
        case "up":
            return store.moveBy(-1), true;
        case "down":
        case "j":
            return store.moveBy(1), true;
        case "pageup":
            return store.moveBy(-state.page), true;
        case "pagedown":
            return store.moveBy(state.page), true;
        case "home":
        case "g":
            return store.moveTo(0), true;
        case "end":
        case "G":
            return store.moveTo(Infinity), true;
        case "left":
            return store.scrollSideways(-1), true;
        case "right":
            return store.scrollSideways(1), true;
        case "s":
            store.openSort();
            return store.choose(1), true;
        case "f6":
        case ">":
        case "<":
            return store.openSort(), true;
        case "P":
            return store.setSort("cpu"), true;
        case "M":
            return store.setSort("mem"), true;
        case "T":
            return store.setSort("time"), true;
        case "N":
            return store.setSort("pid"), true;
        case "I":
            return store.invertSort(), true;
        case "t":
        case "f5":
            return store.toggleTree(), true;
        case "enter":
            if (state.tree)
                store.fold("toggle");
            else
                openOverlay(context, "inspect");
            return true;
        case "+":
        case "=":
            return store.fold("unfold"), true;
        case "-":
            return store.fold("fold"), true;
        case "*":
            return store.foldAll(), true;
        case "/":
        case "f3":
            return store.openText("search"), true;
        case "n":
            return store.findNext(), true;
        case "\\":
        case "f4":
            return store.openText("filter"), true;
        case "u":
            return store.openUser(), true;
        case "space":
            return store.togglePaused(), true;
        case "r":
            return void store.refresh(), true;
        case "k":
        case "f9":
            return openOverlay(context, "signal"), true;
        case "f7":
        case "f8":
            return openOverlay(context, "renice"), true;
        case "i":
            return openOverlay(context, "inspect"), true;
        case "S":
        case "f2":
            return openOverlay(context, "setup"), true;
        case "?":
        case "h":
        case "f1":
            return openOverlay(context, "help"), true;
    }
    return false;
}
/** Keys while the footer asks something. Returns false for keys that should act on the table. */
function promptKey(event, key, store) {
    const { prompt } = store.get();
    if (!prompt)
        return false;
    if (key === "escape")
        return store.cancelPrompt(), true;
    if (prompt.kind === "kill") {
        // Enter is not an answer: it is too easy to hit twice.
        if (key === "y")
            void store.confirmKill("SIGTERM");
        else if (key === "K")
            void store.confirmKill("SIGKILL");
        else if (key === "n" || key === "q")
            store.cancelPrompt();
        return true;
    }
    if (key === "enter")
        return store.acceptPrompt(), true;
    if (prompt.kind === "choose") {
        const next = prompt.what === "sort" ? "s" : "u";
        if (key === "right" || key === next || (key === "tab" && !event.mods.shift))
            return store.choose(1), true;
        if (key === "left" || key === "tab")
            return store.choose(-1), true;
        if (key === "I" || key === "up" || key === "down")
            return false;
        // Anything else closes the list and then does its usual job, except leaving the app.
        store.acceptPrompt();
        return key === "q";
    }
    if (key === "backspace")
        return store.type([...prompt.text].slice(0, -1).join("")), true;
    if (event.mods.ctrl)
        return key === "u" ? (store.type(""), true) : true;
    if (prompt.kind === "search" && key === "f3")
        return store.findNext(event.mods.shift ? -1 : 1), true;
    const text = event.text;
    if (text && !/[\u0000-\u001f\u007f]/.test(text))
        return store.type(prompt.text + text), true;
    // Letters are being typed, but arrows still move through the table.
    return !["up", "down", "pageup", "pagedown"].includes(key);
}
