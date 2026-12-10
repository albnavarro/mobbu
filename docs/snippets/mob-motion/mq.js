import { MobMotionCore } from '@mobMotion';

const isDesktop = MobMotionCore.mq('min', 'desktop'); // window.innerWidth >= 992
const isMobile = MobMotionCore.mq('max', 'desktop'); // window.innerWidth < 992
const desktopBreakpoint = MobMotionCore.mq('get', 'desktop'); // 992
