# HandleStateJS

Lightweight dynamic rendering library with state changes

## Importation

Import the library utilities using `ESM` syntax
```js
import { state, computed, batch, render, untrack } from "./handlestate.mjs";
```

## Usage

You can use the library's primitives to add reactivity to your applications

### state

Create a state manager

```js
const count = state(0);
count.connect(() => {
    // Runs after every update
    console.log(count.get());
});

count.set(v => ++v);
// Output:
// >> 0
// >> 1
```

### computed

Create a derived state

```js
const count = state(0);
const double = computed(() => count.get() * 2);
double.connect(() => {
    // Runs after every update
    console.log(double.get());
});
 
count.set(v => ++v);
// Output:
// >> 0
// >> 2
```

### batch

Group multiple state updates into a single render pass

```js
const a = state(0);
const b = state(0);

render(() => {
    // Runs after every update
    console.log(a.get(), b.get());
});

batch(() => {
    a.set(v => ++v);
    b.set(v => ++v);
});

// Output:
// >> 0 0
// >> 1 1
```

### render

Create a render manager

```js
const count = state(0);

render(() => {
    // Runs after every update
    console.log(count.get());
});

count.set(v => ++v);
// Output:
// >> 0
// >> 1
```

### untrack

Do not track states within the active scope

```js
const a = state(0);
const b = state(0);

render(() => {
     // Runs after every update
     console.log(
         a.get(),
         untrack(() => b.get())
     );
});

a.set(v => ++v);
b.set(v => ++v); // Untracked

// Output:
// >> 0 0
// >> 1 0
```

## Warnings

+ Avoid creating update cycles between renders: if render A sets a state that is read by render B, and render B sets a state that is read by render A, an error will be triggered to prevent the flush from continuing indefinitely.

+ After an infinite render loop error, the renders involved remain connected.

+ A computed must be pure: never call a setter inside a computation.

+ If errors occur during the flush, only the last one will be reported.

## Documentation

*View JSDoc in `handlestate.mjs` file for more information*
