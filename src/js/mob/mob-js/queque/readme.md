## Tick:

#### Write:

- Repeater
- Invalidate
- Bind props
- Render component ( runtime, `renderComponent` )

#### Read:

- Delegate event ( on handler event )
- Load route
- Bind event
- Expose to user.

#### Note:

- A bindProps watcher enters the queue **before** awaiting `repeaterTick`/`invalidateTick`: while it waits the
  queue is not empty, so `tick` covers the whole cascade (bindProps → child repeat/invalidate → nested bindProps).
- Not tracked: DOM writes of bindText/bindObject/bindEffect (next frame), route loading.
- Limit: a component function ( e.g. async component ) rendered by repeat/invalidate/renderComponent must not await
  `tick`: the render is in the queue and waits for that function → deadlock. Use `onMount`.

## RepeaterTick:

#### Write:

- Repeater

#### Read:

- Delegate event ( when create event from main parse function )
- Bind props
- Bind effect
- Bind text
- Bind object

## InvlidateTick:

#### Write:

- Invalidate

#### Read:

- Delegate event ( create event from main parse function )
- Bind props
- Bind effect
- Bind text
- Bind object

## Implementazione

Le tre code sono istanze di `createTickQueue({ name, maxSize })` (`create-tick-queue.js`), che restituisce
`{ queue, isEmpty, increment, tick }`. `tick.js`, `tick-repeater.js` e `tick-invalidate.js` esportano solo i nomi di
ciascuna (`queque`/`incrementTickQueuque`/`tick`, `repeaterQueque`/`incrementRepeaterTickQueuque`/`repeaterTick`,
`invalidateQueque`/`incrementInvalidateTickQueuque`/`invalidateTick`, più `is*QuequeEmpty`).

- **Limite**: 100.000 voci per tutte e tre (`DEFAULT_MAX_QUEUE_SIZE`). Oltre si assume un loop infinito di watch:
  warning e coda svuotata. Deve stare ben sopra il numero di moduli aggiornati insieme: una lista con un repeat o un
  invalidate per riga mette in coda un aggiornamento per riga (con 1000 scattavano falsi allarmi).
