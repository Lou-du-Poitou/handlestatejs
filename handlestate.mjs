/**
 * HandleStateJS
 * @file This is a dynamic rendering library with state management
 * @author lou_du_poitou
 * @license MIT
 * @copyright V / Lou du Poitou 2026
 * @link https://github.com/Lou-du-Poitou/handlestatejs GitHub
 * @version 3.1.0
 * 
 * http://loudupoitou.dns-dynamic.net
 * Made by V / Lou du Poitou
 */

export const {
    state,
    computed,
    batch,
    render,
    untrack
} = (function () {

const MAX_FLUSH_RENDERS = 350; // Safety limit

let __activeScope = null;

let __activeBatch = false;
let __activeFlush = false;

let __pendingRenders = new Set();
let __recomputes = new WeakSet();

let __renderDepth = 0;

/**
 * @internal Allows for the execution of pending renders
 * @returns {void}
 */
function flush() {
    // Don't flush if a batch or a flush is active
    // or if the renderDepth > 0
    if (
        __activeFlush ||
        __activeBatch ||
        __renderDepth > 0
    ) return;
    __activeFlush = true;

    try {
        let error = null;
        let executed = 0;
        
        while (__pendingRenders.size) {
            const queue = [...__pendingRenders];
            __pendingRenders.clear();
        
            for (const render of queue) {
                if (++executed > MAX_FLUSH_RENDERS) {
                    __pendingRenders.clear();
                    throw new Error("infinite render loop detected");
                }

                try {
                    render();
                } catch (err) {
                    error = err;
                }
            }
        }
    
        // Throw the last error at the end of
        // the flush
        if (error) {
            throw error;
        }
    } finally {
        __activeFlush = false;
    }
}

/**
 * The HandleState class allows for the management 
 * of dynamic state rendering.
 */
class HandleState {
    #value;
    #connected = new Set();
    #rendering = false; // To avoid setter in render (infinite loop)

    /**
     * Create the state with an initialValue
     * @param {any} initialValue 
     */
    constructor(initialValue = null) {
        this.#value = initialValue;
    }

    /**
     * Returns the state value
     * @returns {any}
     */
    get() {
        // To track the state if a scope 
        // is active
        __activeScope
            ?.constructor
            ?.track(this);
        return this.#value;
    }

    /**
     * Define the state value
     * @param {any | Function} v 
     * @returns {void}
     */
    set(v) {
        let newValue = v instanceof Function
            ? v(this.#value)
            : v;

        if (Object.is(this.#value, newValue))
            return; // Do not update if the value does not change

        this.#value = newValue;

        if (this.#rendering)
            throw new Error("a setter should not be used in a render");

        this.#rendering = true;
        try {
            __renderDepth++;
            try {
                for (const render of [...this.#connected]) {
                    if (__recomputes.has(render)) {
                        render();
                    } else {
                        __pendingRenders.add(render);
                    }
                }
            } finally {
                __renderDepth--;
            }
        } finally {
            try {
                flush();
            } finally {
                this.#rendering = false;
            }
        }
    }

    /**
     * Connect a render to state management
     * @param {Function} render 
     * @param {Object} options 
     * @param {boolean} [options.firstRender=true]
     * @param {AbortSignal} options.signal
     * @returns {Function} to disconnect the render
     */
    connect(render, options) {
        if (!(render instanceof Function)) {
            throw new TypeError("render must be a Function");
        }

        options = {
            firstRender: true,
            ...options
        };

        // Do not connect the render if the
        // signal is aborted
        if (options.signal?.aborted)
            return () => {};

        this.#connected.add(render);

        // To delete the render with AbortSignal
        options.signal?.addEventListener('abort', () => {
            this.#connected.delete(render);
        }, {
            once: true
        });

        if (options.firstRender) {
            try {
                render();
            } catch (err) {
                this.#connected.delete(render);
                throw err;
            }
        }

        // Returns a function to disconnect the render
        return () => this.disconnect(render);
    }

    /**
     * Disconnect a render to state management
     * @param {Function} render 
     * @returns {void}
     */
    disconnect(render) {
        this.#connected.delete(render);
    }

    /**
     * Disconnect all renders from state management
     * @returns {void}
     */
    destroy() {
        this.#connected.clear();
    }
}

/**
 * The ComputedState class allows for managing the 
 * dynamic rendering of derived states.
 * @extends HandleState
 */
class ComputedState extends HandleState {
    #computation;
    #sources = new Set();
    #disconnect = []; // To disconnect all source renders

    /**
     * Create a derived state based on the values ​​
     * of other state(s)
     * @param {Function} computation 
     */
    constructor(computation) {
        if (!(computation instanceof Function)) {
            throw new TypeError("computation must be a Function");
        }

        super(undefined);
        this.#computation = computation;
        this.#recompute();
    }

    /**
     * @internal Allows tracking of state changes for 
     * a HandleState
     * @param {HandleState} source 
     * @returns {void}
     */
    static track(source) {
        if (
            __activeScope &&
            source !== __activeScope // Avoid infinite loop
        ) {
            __activeScope.#sources.add(source);
        }
    }

    /**
     * Recomputes the state value and produces the new renders
     * @returns {void}
     */
    #recompute() {
        // Disconnects previous renders 
        // and resets the sources
        this.#disconnect.forEach(disc => {
            disc();
        });
        this.#disconnect = [];
        this.#sources.clear();

        const previousScope = __activeScope; // Keep the parent scope
        __activeScope = this;
        try {
            // Set the computed value via the
            // parent setter
            super.set(this.#computation());
        } finally {
            __activeScope = previousScope;
        }

        // Add recompute to the connected renders 
        // of source states
        const recompute = () => this.#recompute();
        __recomputes.add(recompute);
        for (const source of [...this.#sources]) {
            this.#disconnect.push(
                source.connect(recompute, {
                    firstRender: false
                })
            );
        }
    }

    /**
     * A computed state is read-only 
     * (cannot be updated manually)
     */
    set() {
        throw new Error("a computed state is read-only");
    }

    /**
     * Disconnects renders, resets sources and trackers
     * @returns {void}
     */
    destroy() {
        this.#disconnect.forEach(disc => {
            disc();
        });
        this.#disconnect = [];
        this.#sources.clear();
        super.destroy();
    }
}

/**
 * The Render class for managing rendering based on
 * the used states
 */
class Render {
    #render;
    #sources = new Set();
    #disconnect = []; // To disconnect all source renders

    /**
     * Create a render scope
     * @param {Function} render 
     */
    constructor(render) {
        if (!(render instanceof Function)) {
            throw new TypeError("render must be a Function");
        }

        this.#render = render;
        this.#rerender();
    }

    /**
     * @internal Allows tracking of state changes for 
     * a HandleState
     * @param {HandleState} source 
     * @returns {void}
     */
    static track(source) {
        if (__activeScope) {
            __activeScope.#sources.add(source);
        }
    }

    /**
     * Rerender the render function
     * @returns {void}
     */
    #rerender() {
        // Disconnects previous renders 
        // and resets the sources
        this.#disconnect.forEach(disc => {
            disc();
        });
        this.#disconnect = [];
        this.#sources.clear();

        const previousScope = __activeScope; // Keep the parent scope
        __activeScope = this;
        try {
            this.#render();
        } finally {
            __activeScope = previousScope;
        }

        // Add rerender to the connected renders 
        // of source states
        const rerender = () => this.#rerender();
        for (const source of [...this.#sources]) {
            this.#disconnect.push(
                source.connect(rerender, {
                    firstRender: false
                })
            );
        }
    }

    /**
     * Resets sources and trackers
     * @returns {void}
     */
    destroy() {
        this.#disconnect.forEach(disc => {
            disc();
        });
        this.#disconnect = [];
        this.#sources.clear();
    }
}

/**
 * Create a state manager
 * ```js
 * const count = state(0);
 * count.connect(() => {
 *      // Runs after every update
 *      console.log(count.get());
 * });
 * 
 * count.set(v => ++v);
 * // Output:
 * // >> 0
 * // >> 1
 * ```
 * @param {any} value 
 * @returns {HandleState}
 */
function state(value) {
    return new HandleState(value);
}

/**
 * Create a derived state
 * ```js
 * const count = state(0);
 * const double = computed(() => count.get() * 2);
 * double.connect(() => {
 *      // Runs after every update
 *      console.log(double.get());
 * });
 * 
 * count.set(v => ++v);
 * // Output:
 * // >> 0
 * // >> 2
 * ```
 * @param {Function} fn 
 * @returns {ComputedState}
 */
function computed(fn) {
    return new ComputedState(fn);
}

/**
 * Group multiple state updates into a 
 * single render pass
 * ```js
 * const a = state(0);
 * const b = state(0);
 * 
 * render(() => {
 *      // Runs after every update
 *      console.log(a.get(), b.get());
 * });
 * 
 * batch(() => {
 *      a.set(v => ++v);
 *      b.set(v => ++v);
 * });
 * 
 * // Output:
 * // >> 0 0
 * // >> 1 1
 * ```
 * @param {Function} fn SYNCHRONOUS
 * @returns {void}
 */
function batch(fn) {
    if (
        !(fn instanceof Function) ||
        fn.constructor.name === 'AsyncFunction'
    ) {
        throw new TypeError("fn must be a synchronous function");
    }

    if (__activeBatch) // Nested batch
        return fn();

    __activeBatch = true;
    try {
        fn();
    } finally {
        __activeBatch = false;
        flush();
    }
}

/**
 * Create a render manager
 * ```js
 * const count = state(0);
 * 
 * render(() => {
 *      // Runs after every update
 *      console.log(count.get());
 * });
 * 
 * count.set(v => ++v);
 * // Output:
 * // >> 0
 * // >> 1
 * ```
 * @param {Function} fn 
 * @returns {Render}
 */
function render(fn) {
    return new Render(fn);
}

/**
 * Do not track states within the 
 * active scope
 * ```js
 * const a = state(0);
 * const b = state(0);
 * 
 * render(() => {
 *      // Runs after every update
 *      console.log(
 *          a.get(),
 *          untrack(() => b.get())
 *      );
 * });
 * 
 * a.set(v => ++v);
 * b.set(v => ++v); // Untracked
 * 
 * // Output:
 * // >> 0 0
 * // >> 1 0
 * ```
 * @param {Function} fn SYNCHRONOUS
 * @returns {any}
 */
function untrack(fn) {
    if (
        !(fn instanceof Function) ||
        fn.constructor.name === 'AsyncFunction'
    ) {
        throw new TypeError("fn must be a synchronous function");
    }

    const previousScope = __activeScope;
    __activeScope = null;
    try {
        return fn();
    } finally {
        __activeScope = previousScope;
    }
}

return {
    state,
    computed,
    batch,
    render,
    untrack
};

})();
