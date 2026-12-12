const myTween = MobTween.createTimeTween({ data: { x: 0, y: 0 } });
myTween.goTo({ x: 100, y: () => window.innerHeight });

const { x, y } = myTween.get(); // current values
const initial = myTween.getInitialData(); // { x: 0, y: 0 }
const from = myTween.getFrom(); // { x: 0, y: 0 }
const to = myTween.getTo(); // { x: 100, y: 800 }
const toNative = myTween.getToNativeType(); // { x: 100, y: () => window.innerHeight }
const fromNative = myTween.getFromNativeType();
const type = myTween.getType(); // 'TWEEN' | 'SPRING' | 'LERP'
const id = myTween.getId(); // unique id of the instance
const isRelative = myTween.getRelative(); // relative of the constructor ( false )
const isActive = myTween.isActive();
myTween.resetData(); // back to initial data
