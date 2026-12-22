// @ts-check

import { MobScrollerConstant } from './mob-scroller-constant';
import {
    exactMatchInsensitive,
    exactMatchInsensitiveNumberProp,
} from '../utils/regex-validation.js';

/**
 * Support function for parallaxPropertiesIsValid Get exact prop name from constant ( resolve sensitive typing )
 *
 * @param {string | undefined} value
 * @returns String
 */
export const getPropertiesValueFromConstant = (value) => {
    /**
     * If null prevent regex error
     */
    if (!value) return value;

    if (exactMatchInsensitive(value, MobScrollerConstant.PROP_VERTICAL))
        return MobScrollerConstant.PROP_VERTICAL;

    if (exactMatchInsensitive(value, MobScrollerConstant.PROP_HORIZONTAL))
        return MobScrollerConstant.PROP_HORIZONTAL;

    if (exactMatchInsensitive(value, MobScrollerConstant.PROP_ROTATE))
        return MobScrollerConstant.PROP_ROTATE;

    if (exactMatchInsensitive(value, MobScrollerConstant.PROP_ROTATEY))
        return MobScrollerConstant.PROP_ROTATEY;

    if (exactMatchInsensitive(value, MobScrollerConstant.PROP_ROTATEX))
        return MobScrollerConstant.PROP_ROTATEX;

    if (exactMatchInsensitive(value, MobScrollerConstant.PROP_OPACITY))
        return MobScrollerConstant.PROP_OPACITY;

    if (exactMatchInsensitive(value, MobScrollerConstant.PROP_SCALE))
        return MobScrollerConstant.PROP_SCALE;

    if (exactMatchInsensitive(value, MobScrollerConstant.PROP_SCALE_X))
        return MobScrollerConstant.PROP_SCALE_X;

    if (exactMatchInsensitive(value, MobScrollerConstant.PROP_SCALE_Y))
        return MobScrollerConstant.PROP_SCALE_Y;

    return exactMatchInsensitive(value, MobScrollerConstant.PROP_TWEEN)
        ? MobScrollerConstant.PROP_TWEEN
        : value;
};

/**
 * Return unit of measure for parallax form lower/upper mix case typing
 *
 * @param {string | undefined} pattern
 * @returns {string}
 */
export const getStartEndUnitMeasure = (pattern) => {
    if (pattern) {
        if (exactMatchInsensitiveNumberProp(pattern, MobScrollerConstant.PX))
            return MobScrollerConstant.PX;

        if (exactMatchInsensitiveNumberProp(pattern, MobScrollerConstant.VH))
            return MobScrollerConstant.VH;

        if (exactMatchInsensitiveNumberProp(pattern, MobScrollerConstant.VW))
            return MobScrollerConstant.VW;
    }

    return '';
};

/**
 * Return position for parallax form lower/upper mix case typing
 *
 * @param {string} position
 * @returns String
 */
export const getScrollerPositionFromConstant = (position) => {
    if (exactMatchInsensitive(position, MobScrollerConstant.POSITION_TOP))
        return MobScrollerConstant.POSITION_TOP;

    if (exactMatchInsensitive(position, MobScrollerConstant.POSITION_BOTTOM))
        return MobScrollerConstant.POSITION_BOTTOM;

    if (exactMatchInsensitive(position, MobScrollerConstant.POSITION_LEFT))
        return MobScrollerConstant.POSITION_LEFT;

    return exactMatchInsensitive(position, MobScrollerConstant.POSITION_RIGHT)
        ? MobScrollerConstant.POSITION_RIGHT
        : '';
};

/**
 * Return range unit of measure for parallax form lower/upper mix case typing
 *
 * @param {string} string
 * @returns String
 */
export const getRangeUnitMeasure = (string) => {
    if (exactMatchInsensitiveNumberProp(string, MobScrollerConstant.PX))
        return MobScrollerConstant.PX;
    if (exactMatchInsensitiveNumberProp(string, MobScrollerConstant.VH))
        return MobScrollerConstant.VH;
    if (exactMatchInsensitiveNumberProp(string, MobScrollerConstant.VW))
        return MobScrollerConstant.VW;
    if (exactMatchInsensitiveNumberProp(string, MobScrollerConstant.WPERCENT))
        return MobScrollerConstant.WPERCENT;
    if (exactMatchInsensitiveNumberProp(string, MobScrollerConstant.HPERCENT))
        return MobScrollerConstant.HPERCENT;
    return exactMatchInsensitiveNumberProp(string, MobScrollerConstant.DEGREE)
        ? MobScrollerConstant.DEGREE
        : MobScrollerConstant.PX;
};
