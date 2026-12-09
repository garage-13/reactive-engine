## Выбор базового класса сервиса: `AbstractService` vs `BaseREServiceEnhanced`

В `@pravosleva/reactive-engine` доступны два базовых класса для создания сервисов. Главное отличие между ними — **момент вызова хука `onInit()`** относительно инициализации полей класса наследника в стандарте ES2022+.

| Критерий | `AbstractService` | `BaseREServiceEnhanced` |
| :--- | :--- | :--- |
| **Вызов `onInit()`** | **Синхронно** внутри `super(engine)` | **Отложенно** (`setTimeout(..., 0)`) после полного завершения `constructor` наследника |
| **Доступ к полям класса внутри `onInit()`** | Поля наследника (`draft = this.engine.signal('')`) ещё **`undefined`** на момент вызова `onInit()` | Все поля наследника (`signal`, `computed`, `resource`) уже инициализированы и готовы к работе |
| **Где объявлять сигналы** | Внутри `constructor(engine)` через `this.prop = ...` (если используется `onInit`) или как поля класса без `onInit` | Декларативно как поля класса без необходимости писать `constructor` |
| **Сценарий применения** | Синхронная инициализация (например, в SSR или тестах, где важно мгновенное состояние в ту же микрозадачу) | Клиентские сервисы с `effect`, таймерами, WebSockets, поллингом и декларативными полями класса |

### Когда использовать `BaseREServiceEnhanced` (рекомендуется для большинства клиентских сервисов)

Используйте `BaseREServiceEnhanced`, если вы объявляете сигналы, `computed` и `resource` как **поля класса** и запускаете фоновые подписки (`effect`, `setInterval`, сетевые запросы) в методе `onInit()`:

```ts
class TodoService extends BaseREServiceEnhanced {
  // Поля класса инициализируются до запуска onInit()
  items = this.engine.signal<string[]>([])
  count = this.engine.computed(() => this.items.value.length)

  onInit(): void {
    // Безопасно: this.items и this.count уже существуют
    this.engine.effect(() => {
      localStorage.setItem('items', JSON.stringify(this.items.value))
    })
  }
}
```

### Когда использовать `AbstractService`

Используйте `AbstractService`, когда вам нужна **строго синхронная инициализация** в момент инъекции `engine.inject(MyService)` (например, при серверном рендеринге SSR или в синхронных тестах без ожидания макрозадачи). В этом случае инициализируйте поля и стартовые эффекты внутри `constructor(engine)` после вызова `super(engine)`:

```ts
class SyncConfigService extends AbstractService {
  readonly locale: ISignalLike<string>

  constructor(engine: ReactiveEngineCore) {
    super(engine)
    // В AbstractService инициализируем поля внутри constructor,
    // а не дублируем их объявлением ниже конструктора
    this.locale = this.engine.signal('ru')
  }
}
```

::: warning Важно про поля класса в ES2022+
Если вы переопределяете `constructor(engine)` в наследнике `AbstractService` и присваиваете `this.items = ...`, **не дублируйте** объявление `items = ...` в теле класса ниже конструктора: по спецификации JavaScript инициализаторы полей класса выполняются после `super()` и перезапишут ссылку, на которую уже успели подписаться ваши эффекты.
:::
