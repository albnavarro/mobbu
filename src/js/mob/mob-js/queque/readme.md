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
