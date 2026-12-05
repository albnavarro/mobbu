type AnchorPoint =
    | 'left'
    | 'top'
    | 'right'
    | 'bottom'
    | 'bottom-left'
    | 'bottom-right'
    | 'top-left'
    | 'top-right'
    | 'center';

type Rotate = 'x' | 'y' | 'xy' | '';

export type Move3DGPUTheme = 'light' | 'dark';

/**
 * Context of a color function: read when the configuration is resolved (scene build, environment update).
 */
export interface Move3DGPUColorContext {
    theme: Move3DGPUTheme;
}

/**
 * `[r, g, b]` (0..1 in the same space of the svg fills, sRGB encoded; values above 1 allowed) or any css color string.
 */
export type Move3DGPUColorValue = string | [number, number, number];

/**
 * A color, or a function of the context that returns one, e.g. a wireframe that follows the theme:
 * `({ theme }) => (theme === 'dark' ? '#ffffff' : '#000000')`. The function runs again when the `theme` prop changes.
 */
export type Move3DGPUColor =
    | Move3DGPUColorValue
    | ((context: Move3DGPUColorContext) => Move3DGPUColorValue);

export type Move3DGPUMaterialPreset = 'matte' | 'plastic' | 'metal' | 'glass';

/**
 * Preset name, or preset + overrides (all values 0..1).
 */
export type Move3DGPUMaterial =
    | Move3DGPUMaterialPreset
    | {
          preset?: Move3DGPUMaterialPreset;
          roughness?: number;
          metalness?: number;
          specular?: number;

          /**
           * 1 = opaque, below 1 transparent (glass preset: 0.15).
           */
          opacity?: number;

          /**
           * Thin film tint on reflections (soap bubble / dichroic), 0 = off.
           */
          iridescence?: number;
      };

export interface Move3DGPUWireframe {
    /**
     * - `none`: no lines (default)
     * - `overlay`: solid + lines
     * - `hidden`: lines only, the ones behind the solid are hidden
     * - `xray`: lines only, all visible
     */
    mode?: 'none' | 'overlay' | 'hidden' | 'xray';

    /**
     * - `all`: front outline, back outline, vertical edges on sharp corners, rings (default)
     * - `front`: front outline only
     */
    edges?: 'all' | 'front';

    /**
     * Cut lines at regular steps along the depth (the outline repeated inside the solid), 0 = off. Ignored with
     * `edges: 'front'`.
     */
    rings?: number;

    /**
     * Line width in css px.
     */
    width?: number;

    /**
     * Line color, default white.
     */
    color?: Move3DGPUColor;

    /**
     * Line opacity 0..1, default 1.
     */
    opacity?: number;

    /**
     * Degrees (1..180, default 40): min turn of the outline, within a few px, that gets a vertical edge. Convex and
     * concave corners alike. Lower ⇒ wider corners get an edge too.
     */
    cornerAngle?: number;

    /**
     * Default false, `overlay` / `hidden` only: line where the solid cuts through another solid (e.g. a rotating layer
     * that sinks into the one behind it). Same color, width and opacity of the other lines. Computed on screen from
     * the depth of the visible surfaces: only the visible part of the cut, glass excluded.
     */
    intersections?: boolean;

    /**
     * Default false, `overlay` / `hidden` only: line on the silhouette of the solid, where a surface seen sideways ends
     * on something farther (background, another solid, a part of the same solid). The outline of curved walls (taper,
     * bend, curved shapes) that no edge follows. Same color, width and opacity of the other lines, computed on screen
     * as `intersections` (`docs/SILHOUETTE.md`).
     */
    silhouette?: boolean;
}

/**
 * Bevel of the edges between the walls and the caps. The profile is a quarter circle split in `segments` flat faces:
 * 1 = 45° cut, 2 = faces at 22.5° / 67.5°, 3 = 15° / 45° / 75°...
 *
 * The radius is the width on the face where the shape allows it: where the shape is thinner the bevel narrows
 * gradually (and widens again after) keeping the same depth, so it gets steeper instead of vanishing. A thin part that
 * leaves the body at a sharp (or almost sharp, `cornerTolerance`) concave corner has its own bevel: the body keeps the
 * full radius up to the corner. Corners keep
 * the full radius: the faces of the two sides meet on the bisector, short edges and tight curves are absorbed. The
 * depth of the profile is limited to half of `extrude` (`side: 'all'`) or to `extrude` (one side): beyond that a larger
 * radius keeps growing on the face and the profile gets flatter.
 */
export interface Move3DGPUBevel {
    /**
     * Faces of the profile, 0 = no bevel (default), max 8.
     */
    segments?: number;

    /**
     * Max size of the bevel in css px with the drawing at `maxWidth`, default 0. Proportional to the drawing: smaller
     * on a smaller drawing (width and depth), the same bevel outline at every screen size.
     */
    radius?: number;

    /**
     * - `all`: front and back edges (default)
     * - `front`: front edges only
     * - `back`: back edges only
     */
    side?: 'all' | 'front' | 'back';

    /**
     * - `flat`: every face its own normal, crisp facets (default)
     * - `smooth`: normals blended across the profile, the light flows from the wall to the cap
     */
    shading?: 'flat' | 'smooth';

    /**
     * Concave corners drawn as a small arc (an svg fillet) are treated as sharp corners when the radius of the arc is
     * at most this fraction of `radius`, default 0.25: the faces of the two sides meet on the bisector (a frame), each
     * side with its own bevel. Wider concave arcs stay arcs and the bevel narrows gradually along them where the shape
     * gets thinner. 0 = only the corners drawn sharp. Convex corners need no tolerance: an arc tighter than the bevel
     * becomes a sharp frame corner by itself.
     */
    cornerTolerance?: number;

    /**
     * Fixes of the bevel for specific failures, tuned on the current drawings (`gpu/bevel-corrections/`, `BEVEL.md` §5).
     * `true` / `false`: all on / off. An object: the named ones on / off, the others keep their default. Off: the base
     * flow alone, useful to debug a correction or to compare with another outline preparation.
     */
    corrections?: boolean | Move3DGPUBevelCorrections;
}

export interface Move3DGPUBevelCorrections {
    /**
     * Default true. The corner point of a sharp junction that goes too far (narrow notch, thin part) is cut: without
     * the cut the validation shrinks the sides of the junction instead (narrower bevel there).
     */
    cut?: boolean;

    /**
     * Default true. The thickness is also measured as the distance to the nearest side in front (almost opposite):
     * where the ray along the bisector slips past the end of a part in front, the bevel no longer grows into it and gets
     * halved in steps by the validation (jagged bevel with a large radius).
     */
    facing?: boolean;

    /**
     * Default true. Gaussian mean of the measured insets along the outline: where the bevel is limited by the thickness
     * and the side in front is tilted, the levels of the profile no longer wave.
     */
    smoothMeasure?: boolean;
}

/**
 * Preparation of the outline of a layer, before the mesh (`PREPARE.md`): a step of its own on the geometry of the
 * drawing, with or without bevel. Off by default. Sizes in css px with the drawing at `maxWidth` (as `bevel.radius`):
 * proportional to the drawing, the same shape at every screen size, computed once.
 */
export interface Move3DGPULayerPrepare {
    /**
     * Default 0 (off). Closing: a circle of this radius rolls outside the shape and fills what it cannot reach. Concave
     * corners get a fillet of this radius (with a bevel: a continuous fan instead of the miter or the cut), gaps,
     * notches and holes narrower than twice the radius are filled (the drawing changes there). Convex corners stay
     * sharp. Its arcs are never junctions for the bevel.
     */
    close?: number;

    /**
     * Default 0 (off). Opening: a circle of this radius rolls inside the shape, only what it reaches stays. Parts and
     * bridges thinner than twice the radius are removed (a shape can split, or vanish), convex corners get a fillet of
     * this radius (the shape loses its sharp corners). Applied before `close`. Choose it layer by layer.
     */
    open?: number;
}

/**
 * Component `prepare`: `normalize` (parsing, the whole svg) and the defaults of the layers (a node `prepare` replaces
 * them).
 */
export interface Move3DGPUPrepare extends Move3DGPULayerPrepare {
    /**
     * Self crossing paths and overlapping subpaths rebuilt as their true outline (fill rule of the svg): walls, wireframe
     * and bevel only along the real edge of the filled area.
     * - `false`: never, the svg as it is (default)
     * - `'auto'`: only the shapes that cross themselves, clean shapes stay untouched (suggested)
     * - `true`: every shape (micro edges below the precision of the grid are dropped)
     */
    normalize?: 'auto' | boolean;
}

/**
 * Taper (`TAPER.md`): the section of the solid scales along the depth, the front face never moves (the drawing seen
 * from the front stays the same). Every shape scales around the center of its own box: no shape slides toward the
 * center of the layer. Static: computed once with the mesh. Off by default (`scale: 1`).
 */
export interface Move3DGPUTaper {
    /**
     * Default `taper`. The two modes exclude each other.
     * - `taper`: from the front (scale 1) to the back (scale `scale`), along `curve`.
     * - `bulge`: front and back stay at scale 1, the section reaches `scale` at `center` along an arc: above 1 a barrel
     *   (roundness), below 1 an hourglass.
     */
    mode?: 'taper' | 'bulge';

    /**
     * Default 1 (off), 0.05..4. `taper`: scale of the back face. `bulge`: scale at `center`.
     */
    scale?: number;

    /**
     * Mode `taper` only, default `linear`. `s`: smooth start and end (the wall leaves the faces straight), the change is
     * half done at `center`.
     */
    curve?: 'linear' | 's';

    /**
     * 0..1 along the depth from the front to the back (limited to 0.05..0.95), default 0.5. Inflection of the `s` curve
     * or peak of the `bulge` arc: 0.5 symmetric, otherwise a different attack and decay. Not used by `linear`.
     */
    center?: number;

    /**
     * Bands along the depth for the curves (1..64), default 8: more bands, smoother wall, but the vertices of the walls
     * grow by the same factor. `linear` needs none (the walls stay flat).
     */
    segments?: number;
}

/**
 * A point of a box: anchor vocabulary (`center`, `left`, `top-right`, ...) or fractions of the box (`{ x: 0..1, y: 0..1 }`,
 * 0 = left / top).
 */
export type Move3DGPUDeformOrigin = AnchorPoint | { x: number; y: number };

/**
 * Bend (`DEFORM.md`): the slab wraps around a cylinder, or around a sphere with `direction: 'both'`. A node bends
 * together with all its descendants as one space (children moved in depth stay concentric); a descendant with its own
 * `bend` replaces it for its subtree. Off by default.
 */
export interface Move3DGPUBend {
    /**
     * Degrees of curvature on the whole box (node and descendants, at rest) along `direction`, default 0 (off): the
     * radius is `length / angle`, the same shape at every screen size. Positive: the edges go back (convex toward the
     * viewer). 360 = a closed cylinder. With `direction: 'both'` along the longer side of the box: the corners go past
     * the back of the sphere when they reach 180° from `origin` (a warning in the console).
     */
    angle?: number;

    /**
     * Degrees added by the orbit: `angle + range × delta / factor`. Default 0.
     */
    range?: number;

    /**
     * Direction along which the shape curves, default `horizontal` (a can label: cylinder with a vertical axis).
     * `vertical`: a sheet rolling from the top. A number: degrees from the horizontal (clockwise on screen). `both`:
     * the shape wraps around a sphere, every edge goes back; `angle` is measured along the longer side of the box (on a
     * wide drawing the horizontal profile of `horizontal`, plus the same curvature vertically).
     */
    direction?: 'horizontal' | 'vertical' | 'both' | number;

    /**
     * The line that does not move, default `center` (symmetric). Only its position along `direction` counts: `left`
     * keeps the left edge still and rolls the rest. With `both`: the point that does not move, the center of the cap.
     */
    origin?: Move3DGPUDeformOrigin;

    /**
     * Limit of the animated value (absolute degrees, at most 360), default 360. The mesh is sliced for the largest value
     * it can reach: with a `range` lower it to what is needed (`xLimit` / `yLimit` do not limit the orbit by default).
     */
    max?: number;

    /**
     * Degrees between two planes of the slicing (0.5..90), default 3.
     */
    step?: number;
}

/**
 * Shadows cast by the solids on each other (shadow map from the light direction). Off by default.
 */
export interface Move3DGPUShadow {
    /**
     * Default false.
     */
    enabled?: boolean;

    /**
     * 0..1, default 0.6: how much of the direct light a shadow removes (1 = only ambient left).
     */
    strength?: number;

    /**
     * Blur radius of the shadow edges in css px, default 2 (0 = hardest the map allows).
     */
    softness?: number;

    /**
     * Css px, default 1: a surface closer than this to the occluder (along the light) is not shadowed. Hides shadow
     * acne and the shadows between shapes of the same layer (paint order steps).
     */
    bias?: number;

    /**
     * Css px, default no limit: solids deeper than this are fitted in the shadow map only up to this depth (from
     * their front face). Very deep extrusions (e.g. `extrude: 2000`) widen the area the map has to cover: with a limit
     * the shadows are sharper, the part of the solid beyond it casts no shadow.
     */
    fitDepth?: number;

    /**
     * Shadow map size in texels (256..4096, default 2048): the map covers the casters, bigger ⇒ sharper.
     */
    mapSize?: number;
}

export interface Move3DGPUNodeProps {
    /**
     * Svg layer id (`g[type="layer"][id]`), omit for pure group nodes.
     */
    layer?: string;

    /**
     * Solid thickness in px, fallback to the component `extrude` prop.
     */
    extrude?: number;

    /**
     * Fallback to the component `material` prop.
     */
    material?: Move3DGPUMaterial;

    /**
     * Fallback to the component `wireframe` prop.
     */
    wireframe?: Move3DGPUWireframe;

    /**
     * Fallback to the component `bevel` prop.
     */
    bevel?: Move3DGPUBevel;

    /**
     * Fallback to the component `prepare` prop (`close` / `open`, `normalize` is for the whole svg).
     */
    prepare?: Move3DGPULayerPrepare;

    /**
     * Fallback to the component `taper` prop.
     */
    taper?: Move3DGPUTaper;

    /**
     * Curve resolution of the layer: segments along the viewBox width, 60..2400. Fallback to the component `detail`
     * prop.
     */
    detail?: number;

    /**
     * Bend of the node and its descendants (inherited). On the root node: the whole drawing. `false`: the node and its
     * descendants leave the inherited bend and stay flat (e.g. a background far behind the axis of the cylinder, which
     * would turn inside out); a descendant with its own `bend` bends its subtree anyway.
     */
    bend?: Move3DGPUBend | false;

    /**
     * Only with the component `shadow` enabled. Default: true for opaque visible solids, false for transparent
     * materials and `hidden` / `xray` wireframe.
     */
    castShadow?: boolean;

    /**
     * Only with the component `shadow` enabled. Default true.
     */
    receiveShadow?: boolean;

    depth?: number;
    initialDepth?: number;
    rotate?: Rotate;
    range?: number;
    initialRotate?: number;
    anchorPoint?: AnchorPoint;
    animate?: boolean;

    /**
     * Px translation.
     */
    offsetX?: number;
    offsetY?: number;
    id?: number | string;
}

export interface Move3DGPUChildren {
    props: Move3DGPUNodeProps;
    children?: Move3DGPUChildren[];
}

export interface Move3DGPUSvgSize {
    viewportWidth: number;
    viewportHeight: number;
    /**
     * Component (canvas) size in css px.
     */
    availableWidth: number;
    availableHeight: number;
    intrinsicWidth: number;
    intrinsicHeight: number;
    /**
     * Largest width that keeps the drawing within `fitRatio` of the available size on both axes, capped by `maxWidth`.
     */
    fitWidth: number;
}

export interface Move3DGPUType {
    props: {
        svg: string;
        shape: Move3DGPUChildren[];
        extrude: number;
        material: Move3DGPUMaterial;
        wireframe: Move3DGPUWireframe;
        bevel: Move3DGPUBevel;
        prepare: Move3DGPUPrepare;
        /**
         * Default taper of the layers (a node `taper` replaces it), default off.
         */
        taper: Move3DGPUTaper;
        /**
         * Curve resolution: segments along the viewBox width, 60..2400, default 600. Sets the density of the whole mesh:
         * caps, walls, bevel, wireframe. Lower: fewer triangles, faceted curves.
         */
        detail: number;
        /**
         * Color theme passed to the color functions (`Move3DGPUColor`), default `light`. A change rebuilds the scene and
         * the environment colors.
         */
        theme: Move3DGPUTheme;
        shadow: Move3DGPUShadow;
        environmentIntensity: number;
        skyColor: Move3DGPUColor;
        groundColor: Move3DGPUColor;
        ambient: number;
        lightDirection: [number, number, number];
        getSvgWidth: (arg0: Move3DGPUSvgSize) => number;
        fitRatio: number;
        maxWidth: number;
        unsupportedMessage: string;
        drag: boolean;
        centerToViewoport: boolean;
        perspective: number;
        xDepth: number;
        yDepth: number;
        xLimit: number;
        yLimit: number;
        factor: number;
        afterInit: (element: HTMLElement) => void;
        onUpdate: (arg0: {
            delta: number;
            deltaX: number;
            deltaY: number;
        }) => void;
    };
    state: {
        useScroll: boolean;
        isUnsupported: boolean;
    };
    ref: {
        canvas: HTMLCanvasElement;
    };
}
