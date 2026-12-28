"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.commandParts = commandParts;
exports.fitCommand = fitCommand;
const processes_1 = require("./processes");
function commandParts(cmd) {
    // Kernel threads are named in brackets and may contain slashes that are not paths.
    if (/^\[.*\]$/.test(cmd))
        return ["", cmd, ""];
    const program = (0, processes_1.executablePart)(cmd);
    // Paths may contain spaces, but a space followed by a slash starts an argument. Bare names end at the first space.
    const end = program.split(program.startsWith("/") ? /\s+\// : /\s/, 1)[0].length;
    const slash = cmd.lastIndexOf("/", end - 1) + 1;
    return [cmd.slice(0, slash), cmd.slice(slash, end), cmd.slice(end)];
}
/** Gives up the directory when it would push the program's name off the line. */
function fitCommand([path, name, args], room) {
    return path.length > 2 && path.length + name.length > room ? ["…/", name, args] : [path, name, args];
}
