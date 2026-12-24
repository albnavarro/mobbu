// @ts-check

/**
 * Get the nodes that can stay where they are: the longest sequence already in the right order ( longest increasing
 * subsequence of the current positions ).
 *
 * @param {object} params
 * @param {Node[]} params.nodes - Nodes in the final order, without duplicates.
 * @param {Map<Node, number>} params.currentPosition - Position in the container. New nodes are not in the map.
 * @returns {Set<Node>}
 */
const getStableNodes = ({ nodes, currentPosition }) => {
    /**
     * For each length, the last node of the sequence with the lowest position.
     *
     * @type {{ node: Node; position: number; previous: any }[]}
     */
    const tails = [];

    for (const node of nodes) {
        const position = currentPosition.get(node);
        if (position === undefined) continue;

        /**
         * First tail with a higher position ( binary search, tails are sorted ).
         */
        let start = 0;
        let end = tails.length;

        while (start < end) {
            const middle = Math.floor((start + end) / 2);
            if (tails[middle].position < position) start = middle + 1;
            else end = middle;
        }

        tails[start] = { node, position, previous: tails[start - 1] };
    }

    const stableNodes = new Set();
    let current = tails.at(-1);

    while (current) {
        stableNodes.add(current.node);
        current = current.previous;
    }

    return stableNodes;
};

/**
 * Put the items in the container in the given order, with the fewest DOM moves.
 *
 * - A node already in the right order is never detached: detaching it loses focus, scroll and running animations, fires
 *   the `disconnectedCallback` of a custom element and costs style and layout of the whole item.
 * - New nodes and nodes out of order are inserted in groups, one insertion for each group of consecutive nodes.
 * - The container belongs to the repeater: every other node is removed.
 *
 * @param {object} params
 * @param {HTMLElement} params.container
 * @param {Node[]} params.nodes - Root node of every item, in the final order.
 * @returns {void}
 */
export const placeItems = ({ container, nodes }) => {
    /**
     * Without duplicates: keys equal as string ( 1 and '1' ) share the same components, so the same root node.
     */
    const items = new Set(nodes);
    const currentNodes = [...container.childNodes];

    for (const node of currentNodes) {
        if (!items.has(node)) node.remove();
    }

    const stableNodes = getStableNodes({
        nodes: [...items],
        currentPosition: new Map(
            currentNodes.map((node, index) => [node, index])
        ),
    });

    const fragment = new DocumentFragment();

    for (const node of items) {
        if (!stableNodes.has(node)) {
            fragment.append(node);
            continue;
        }

        if (fragment.hasChildNodes())
            /** @type {ChildNode} */ (node).before(fragment);
    }

    if (fragment.hasChildNodes()) container.append(fragment);
};
