const mySequencer = MobTween.createSequencer({ data: { x: 0 }, duration: 10 })
    .goTo({ x: 100 }, { start: 0, end: 10 })
    .label('half', 5);

mySequencer.getType(); // 'sequencer'
mySequencer.getDuration(); // 10
mySequencer.getLabels(); // [{ name: 'half', time: 5 }]

const myTimeline = MobTimeline.createSyncTimeline({ duration: 1000 }).add(
    mySequencer
);

mySequencer.getDuration(); // 10
mySequencer.getLabels(); // [{ name: 'half', time: 500 }]
