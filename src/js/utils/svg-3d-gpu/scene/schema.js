/**
 * Helpers on the schema tree (`Svg3DChildren`): every helper returns a copy with some props changed, the other props
 * (the ones of the component too, `P`) come unchanged from `shape`. Variants of a page share one schema.
 */

/**
 * Copy of a schema with per layer node props merged on top (e.g. `castShadow: false` on a layer, a different
 * material): every other prop comes unchanged from `shape`, a variant needs no copy of the schema.
 *
 * @template {import('../type').Svg3DNodeProps} P
 * @param {object} params
 * @param {import('../type').Svg3DChildren<P>[]} params.shape
 * @param {Record<string, P>} params.propsByLayer
 * @returns {import('../type').Svg3DChildren<P>[]}
 */
export const withLayerProps = ({ shape, propsByLayer }) => {
    return shape.map(({ props, children }) => ({
        props: props.layer ? { ...props, ...propsByLayer[props.layer] } : props,
        children: withLayerProps({ shape: children ?? [], propsByLayer }),
    }));
};

/**
 * Copy of a schema with `props` merged into the nodes at the top level (the roots of the tree), e.g. a `bend` that the
 * whole tree inherits. Children are shared with `shape`.
 *
 * @template {import('../type').Svg3DNodeProps} P
 * @param {object} params
 * @param {import('../type').Svg3DChildren<P>[]} params.shape
 * @param {P} params.props
 * @returns {import('../type').Svg3DChildren<P>[]}
 */
export const withRootProps = ({ shape, props }) =>
    shape.map((node) => ({ ...node, props: { ...node.props, ...props } }));

/**
 * Copy of a schema with a wireframe on every node that has a layer: `wireframe` is shared, `byLayer` merges per layer
 * overrides on top of it (e.g. more rings on a thicker solid), `propsByLayer` overrides other node props of the variant
 * (e.g. a different material). Every other prop comes unchanged from `shape`, so a wireframe variant needs no copy of
 * the schema.
 *
 * @template {import('../type').Svg3DNodeProps} P
 * @param {object} params
 * @param {import('../type').Svg3DChildren<P>[]} params.shape
 * @param {import('../type').Svg3DWireframe} params.wireframe
 * @param {Record<string, import('../type').Svg3DWireframe>} [params.byLayer]
 * @param {Record<string, P>} [params.propsByLayer]
 * @returns {import('../type').Svg3DChildren<P>[]}
 */
export const withWireframe = ({
    shape,
    wireframe,
    byLayer = {},
    propsByLayer = {},
}) => {
    return shape.map(({ props, children }) => ({
        props: props.layer
            ? {
                  ...props,
                  ...propsByLayer[props.layer],
                  wireframe: { ...wireframe, ...byLayer[props.layer] },
              }
            : props,
        children: withWireframe({
            shape: children ?? [],
            wireframe,
            byLayer,
            propsByLayer,
        }),
    }));
};

/**
 * Copy of a schema with a bevel on every node that has a layer: `bevel` is shared, `byLayer` merges per layer overrides
 * on top of it (e.g. no bevel on a thin layer: `{ segments: 0 }`). Every other prop comes unchanged from `shape`.
 *
 * @template {import('../type').Svg3DNodeProps} P
 * @param {object} params
 * @param {import('../type').Svg3DChildren<P>[]} params.shape
 * @param {import('../type').Svg3DBevel} params.bevel
 * @param {Record<string, import('../type').Svg3DBevel>} [params.byLayer]
 * @returns {import('../type').Svg3DChildren<P>[]}
 */
export const withBevel = ({ shape, bevel, byLayer = {} }) => {
    return shape.map(({ props, children }) => ({
        props: props.layer
            ? { ...props, bevel: { ...bevel, ...byLayer[props.layer] } }
            : props,
        children: withBevel({ shape: children ?? [], bevel, byLayer }),
    }));
};

/**
 * Copy of a schema with a preparation of the outline (`close` / `open`) on every node that has a layer: `prepare` is
 * shared, the `prepare` the node already has in `shape` goes on top of it, then `byLayer` (e.g. an opening on one layer
 * only: `{ open: 3 }`). Every other prop comes unchanged from `shape`.
 *
 * @template {import('../type').Svg3DNodeProps} P
 * @param {object} params
 * @param {import('../type').Svg3DChildren<P>[]} params.shape
 * @param {import('../type').Svg3DLayerPrepare} params.prepare
 * @param {Record<string, import('../type').Svg3DLayerPrepare>} [params.byLayer]
 * @returns {import('../type').Svg3DChildren<P>[]}
 */
export const withPrepare = ({ shape, prepare, byLayer = {} }) => {
    return shape.map(({ props, children }) => ({
        props: props.layer
            ? {
                  ...props,
                  prepare: {
                      ...prepare,
                      ...props.prepare,
                      ...byLayer[props.layer],
                  },
              }
            : props,
        children: withPrepare({ shape: children ?? [], prepare, byLayer }),
    }));
};

/**
 * Copy of a schema with a taper on every node that has a layer: `taper` is shared, `byLayer` merges per layer overrides
 * on top of it (e.g. a bulge on one layer only, or `{ scale: 1 }` to leave a layer straight). Every other prop comes
 * unchanged from `shape`.
 *
 * @template {import('../type').Svg3DNodeProps} P
 * @param {object} params
 * @param {import('../type').Svg3DChildren<P>[]} params.shape
 * @param {import('../type').Svg3DTaper} params.taper
 * @param {Record<string, import('../type').Svg3DTaper>} [params.byLayer]
 * @returns {import('../type').Svg3DChildren<P>[]}
 */
export const withTaper = ({ shape, taper, byLayer = {} }) => {
    return shape.map(({ props, children }) => ({
        props: props.layer
            ? { ...props, taper: { ...taper, ...byLayer[props.layer] } }
            : props,
        children: withTaper({ shape: children ?? [], taper, byLayer }),
    }));
};

/**
 * Color that follows the theme of the scene (e.g. a wireframe black on light, white on dark): a color function
 * (`Svg3DColor`), resolved when the scene is built and again on every theme change.
 *
 * @param {object} params
 * @param {import('../type').Svg3DColorValue} params.light
 * @param {import('../type').Svg3DColorValue} params.dark
 * @returns {import('../type').Svg3DColor}
 */
export const byTheme =
    ({ light, dark }) =>
    ({ theme }) =>
        theme === 'dark' ? dark : light;

/**
 * Copy of a schema with a curve resolution (`detail`) on every node that has a layer: `detail` for the whole shape,
 * `byLayer` on top of it (e.g. fewer triangles on a small layer: `{ letter_p_pieces: 150 }`). Without `detail` the
 * nodes not in `byLayer` keep their own value (or the scene `detail`). Every other prop comes unchanged from `shape`.
 *
 * @template {import('../type').Svg3DNodeProps} P
 * @param {object} params
 * @param {import('../type').Svg3DChildren<P>[]} params.shape
 * @param {number} [params.detail]
 * @param {Record<string, number>} [params.byLayer]
 * @returns {import('../type').Svg3DChildren<P>[]}
 */
export const withDetail = ({ shape, detail, byLayer = {} }) => {
    return shape.map(({ props, children }) => {
        const value = props.layer
            ? (byLayer[props.layer] ?? detail ?? props.detail)
            : undefined;

        return {
            props: value === undefined ? props : { ...props, detail: value },
            children: withDetail({ shape: children ?? [], detail, byLayer }),
        };
    });
};
