"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CompareStore = void 0;
const demo_1 = require("../core/demo");
const processes_1 = require("../core/processes");
const initial = (options) => ({
    snapshot: null,
    loading: true,
    paused: false,
    sort: options.sort,
    swapped: false,
    top: options.top,
    updatedAt: null,
});
class CompareStore {
    options;
    state;
    listeners = new Set();
    timer;
    running = false;
    inFlight = false;
    constructor(options) {
        this.options = options;
        this.state = initial(options);
    }
    get() {
        return this.state;
    }
    subscribe(listener) {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }
    set(patch) {
        this.state = { ...this.state, ...patch };
        for (const listener of this.listeners)
            listener();
    }
    async refresh(force = false) {
        if (this.inFlight && !force)
            return;
        if (this.inFlight)
            return;
        this.inFlight = true;
        try {
            const snapshot = this.options.demo
                ? (0, demo_1.demoCompare)(this.options.left, this.options.right)
                : await (0, processes_1.sampleCompare)(this.options.left, this.options.right);
            this.set({ snapshot, loading: false, updatedAt: Date.now() });
        }
        finally {
            this.inFlight = false;
        }
    }
    start() {
        if (this.running)
            return;
        this.running = true;
        void this.refresh();
        const loop = () => {
            if (!this.running)
                return;
            if (!this.state.paused)
                void this.refresh();
            this.timer = setTimeout(loop, Math.max(200, this.options.interval * 1000));
            this.timer.unref();
        };
        this.timer = setTimeout(loop, Math.max(200, this.options.interval * 1000));
        this.timer.unref();
    }
    stop() {
        this.running = false;
        if (this.timer)
            clearTimeout(this.timer);
    }
    toggleSort() {
        const order = ["cpu", "mem", "rss"];
        this.set({ sort: order[(order.indexOf(this.state.sort) + 1) % order.length] });
    }
    togglePaused() {
        this.set({ paused: !this.state.paused });
    }
    swap() {
        this.set({ swapped: !this.state.swapped });
    }
}
exports.CompareStore = CompareStore;
