import { MouseTrail } from '@commonComponent/mouse-trail/definition';
import { Move3D } from '@commonComponent/move-3d/definition';
import { updateQuickNavState } from '@commonComponent/quick-nav/utils';
import { htmlObject, MobJs } from '@mobJs';
import { parseSvg } from '@utils/parse-svg';
import { loadTextContent } from '@utils/utils';
import { rdp_01_schema } from './data';
import { H1Standalone } from '@commonComponent/typography/h1-standalone/definition';
import { MobMotionCore } from '@mobMotion';
import { OnlyTablet } from '@commonComponent/only-tablet/definition';

export const lettering01 = async () => {
    const { data: bg } = await loadTextContent({
        source: './asset/svg/rdp.svg?v=1.3',
    });

    if (MobMotionCore.mq('max', 'medium')) {
        return htmlObject({
            content: [
                {
                    className: 'l-background-shape',
                    content: bg,
                },
                {
                    component: OnlyTablet,
                },
            ],
        });
    }

    const { data: letteringMob } = await loadTextContent({
        source: './asset/svg/lettering-mob.svg?v=0.9',
    });

    const [
        u0,
        u1,
        o,
        o_b,
        m1,
        m1_b,
        m2,
        m3,
        m3_b,
        m4,
        m4_b,
        b1,
        b1_b,
        b3,
        b4,
        b5,
        sign,
        b1_stone,
        m1_stone,
    ] = [
        'U0_block',
        'U1_block',
        'O_block',
        'O_b_block',
        'M1_block',
        'M1_b_block',
        'M2_block',
        'M3_block',
        'M3_b_block',
        'M4_block',
        'M4_b_block',
        'B1_block',
        'B1_b_block',
        'B3_block',
        'B4_block',
        'B5_block',
        'sign',
        'Bstone_1_block',
        'Mstone_1_block',
    ].map((id) => {
        return parseSvg({
            svg: letteringMob,
            id: id,
        });
    });

    /**
    Quicknav
    */
    updateQuickNavState({
        active: true,
        prevRoute: '#rdp-01-gpu',
        nextRoute: '#mob-01-gpu',
        backRoute: '#svg-overview',
    });

    return htmlObject({
        tag: 'main',
        className: 'l-mob-01',
        content: [
            {
                component: H1Standalone,
                modules: MobJs.staticProps(
                    /** @type {import('@commonComponent/typography/h1-standalone/type').H1Standalone['props']} */ ({
                        text: 'Svg animation: Mob01 <span>( Human version )</span>',
                    })
                ),
            },
            {
                className: 'l-background-shape',
                content: bg,
            },
            {
                component: MouseTrail,
            },
            {
                component: Move3D,
                modules: MobJs.staticProps(
                    /** @type {import('@commonComponent/move-3d/type').Move3DType['props']} */ ({
                        shape: rdp_01_schema({
                            u0,
                            u1,
                            o,
                            o_b,
                            m1,
                            m2,
                            m3,
                            m4,
                            b1,
                            b1_b,
                            b3,
                            b4,
                            b5,
                            sign,
                            m1_b,
                            m3_b,
                            m4_b,
                            b1_stone,
                            m1_stone,
                        }),
                        xDepth: 100,
                        yDepth: 30,
                        factor: 20,
                        xLimit: 10,
                        yLimit: 20,
                        drag: true,
                        perspective: 1000,
                    })
                ),
            },
        ],
    });
};
