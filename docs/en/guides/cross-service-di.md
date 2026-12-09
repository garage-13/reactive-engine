## Choosing a Base Service Class: `AbstractService` vs `BaseREServiceEnhanced`

https://t.me/bash_exp_ru/3393

`@pravosleva/reactive-engine` provides two base classes for services. The key difference between them is **when the `onInit()` lifecycle hook executes** relative to ES2022+ subclass field initialization.

| Criteria | `AbstractService` | `BaseREServiceEnhanced` |
| :--- | :--- | :--- |
| **`onInit()` execution** | **Synchronously** inside `super(engine)` | **Deferred** (`setTimeout(..., 0)`) after the subclass `constructor` finishes completely |
| **Access to class fields inside `onInit()`** | Subclass fields (`draft = this.engine.signal('')`) are still **`undefined`** when `onInit()` runs | All subclass fields (`signal`, `computed`, `resource`) are already initialized and ready |
| **Where to declare signals** | Inside `constructor(engine)` via `this.prop = ...` (if using `onInit`), or as class fields without `onInit` | Declaratively as class fields with no need to write a `constructor` |
| **Best suited for** | Synchronous initialization (e.g., SSR or unit tests requiring immediate state in the same tick) | Client-side services with `effect`, timers, WebSockets, polling, and declarative class fields |

### When to use `BaseREServiceEnhanced` (Recommended for most client services)

Use `BaseREServiceEnhanced` when declaring signals, `computed` properties, and `resource` instances as **class fields** and starting background subscriptions (`effect`, `setInterval`, network polling) inside `onInit()`:

```ts
class TodoService extends BaseREServiceEnhanced {
  // Class fields are initialized before onInit() runs
  items = this.engine.signal<string[]>([])
  count = this.engine.computed(() => this.items.value.length)

  onInit(): void {
    // Safe: this.items and this.count are already defined
    this.engine.effect(() => {
      localStorage.setItem('items', JSON.stringify(this.items.value))
    })
  }
}
```

### When to use `AbstractService`

Use `AbstractService` when you need **strictly synchronous initialization** at the exact moment `engine.inject(MyService)` is called (for example, during Server-Side Rendering or in synchronous unit tests without waiting for a macrotask). In that case, initialize properties and startup effects inside `constructor(engine)` right after `super(engine)`:

```ts
class SyncConfigService extends AbstractService {
  readonly locale: ISignalLike<string>

  constructor(engine: ReactiveEngineCore) {
    super(engine)
    // In AbstractService, assign properties inside constructor
    // rather than re-declaring field initializers below it
    this.locale = this.engine.signal('en')
  }
}
```

::: warning Watch Out for ES2022+ Class Field Initializers
If you define a `constructor(engine)` in an `AbstractService` subclass and assign `this.items = ...`, **do not duplicate** `items = ...` as a class field initializer below the constructor. Per the JavaScript specification, class field initializers run after `super()` and will overwrite the signal reference that your startup effects already subscribed to.
:::
