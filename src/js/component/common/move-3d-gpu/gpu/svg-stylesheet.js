/**
 * Style of the svg elements: inline `style`, `<style>` rules, presentation attributes.
 *
 * Inkscape writes inline `style` only. Other editors put the fills in a stylesheet (Illustrator by default:
 * `<style>.st0{fill:#E30613;}</style>` and `class="st0"`): without it every shape would fall back to black.
 *
 * Cascade, as in the browser (svg 2): `!important` rules, then the inline `style`, then the `<style>` rules by
 * specificity and order, then the presentation attribute (`fill="..."`). Selectors are matched by the dom
 * (`Element.matches`): any selector the dom knows works, an invalid one is skipped. `@media` and the other at-rules are
 * skipped: a static drawing has no media to test.
 *
 * Without `<style>` rules (every Inkscape svg) only the inline `style` and the attributes are read, as before.
 */

/**
 * @typedef {object} Declaration
 * @property {string} value
 * @property {boolean} isImportant
 */

/**
 * @typedef {object} StyleRule
 * @property {string} selector - One selector (a selector list is split).
 * @property {number} specificity - Ids × 10000 + classes, attributes and pseudo-classes × 100 + types.
 * @property {Map<string, Declaration>} declarations - By property name (lowercase).
 */

/**
 * Value of a property of an element, null when no source sets it.
 *
 * @typedef {(element: Element, name: string) => string | null} StyleReader
 */

/**
 * Split `text` on `separator`, outside quotes and parentheses (`url(data:...;base64,...)`, `"a;b"`).
 *
 * @param {string} text
 * @param {string} separator - One character.
 * @returns {string[]}
 */
const splitOutside = (text, separator) => {
    /**
    @type {string[]}
    */
    const parts = [];
    let depth = 0;
    let quote = '';
    let start = 0;

    for (let index = 0; index < text.length; index++) {
        const char = text[index];
        if (quote) {
            if (char === '\\') index++;
            else if (char === quote) quote = '';
            continue;
        }

        switch (char) {
            case '"':
            case "'": {
                quote = char;
                break;
            }
            case '(': {
                depth++;
                break;
            }
            case ')': {
                depth = Math.max(0, depth - 1);
                break;
            }
            default: {
                if (char === separator && depth === 0) {
                    parts.push(text.slice(start, index));
                    start = index + 1;
                }
            }
        }
    }

    parts.push(text.slice(start));
    return parts;
};

/**
 * Declarations of a declaration block (`fill: red; opacity: .5 !important`).
 *
 * @param {string} block
 * @returns {Map<string, Declaration>}
 */
const parseDeclarations = (block) => {
    /**
    @type {Map<string, Declaration>}
    */
    const declarations = new Map();

    for (const declaration of splitOutside(block, ';')) {
        const separator = declaration.indexOf(':');
        if (separator === -1) continue;

        const name = declaration.slice(0, separator).trim().toLowerCase();
        let value = declaration.slice(separator + 1).trim();
        const isImportant = /!\s*important\s*$/i.test(value);
        if (isImportant) value = value.replace(/!\s*important\s*$/i, '').trim();
        if (!name || !value) continue;

        // In a block the last declaration wins, an important one over a normal one.
        const previous = declarations.get(name);
        if (!isImportant && previous?.isImportant) continue;
        declarations.set(name, { value, isImportant });
    }

    return declarations;
};

/**
 * Specificity of one selector, close to the css one: ids, then classes / attributes / pseudo-classes, then types and
 * pseudo-elements.
 *
 * @param {string} selector
 * @returns {number}
 */
const getSpecificity = (selector) => {
    let rest = selector.replaceAll(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '');

    /**
     * @param {RegExp} pattern
     * @returns {number}
     */
    const take = (pattern) => {
        const count = rest.match(pattern)?.length ?? 0;
        rest = rest.replaceAll(pattern, ' ');
        return count;
    };

    const attributes = take(/\[[^\]]*\]/g);
    const ids = take(/#[\w-]+/g);
    const classes = take(/\.[\w-]+/g);
    const pseudoElements = take(/::[\w-]+/g);
    const pseudoClasses = take(/:[\w-]+/g);
    const types = rest.match(/(?:^|[\s>+~(,])[a-z][\w-]*/gi)?.length ?? 0;

    return (
        ids * 10_000 +
        (classes + attributes + pseudoClasses) * 100 +
        types +
        pseudoElements
    );
};

/**
 * End of the block that opens at `open` (index of its `{`), nested blocks included.
 *
 * @param {string} text
 * @param {number} open
 * @returns {number} Index after the closing `}`.
 */
const skipBlock = (text, open) => {
    let depth = 0;
    for (let index = open; index < text.length; index++) {
        if (text[index] === '{') depth++;
        else if (text[index] === '}') {
            depth--;
            if (depth === 0) return index + 1;
        }
    }

    return text.length;
};

/**
 * Style rules of a stylesheet, in order. At-rules (`@media`, `@font-face`, `@import`...) are skipped.
 *
 * @param {string} css
 * @returns {StyleRule[]}
 */
const parseStylesheet = (css) => {
    const text = css
        .replaceAll(/\/\*[\s\S]*?\*\//g, '')
        .replaceAll('<![CDATA[', '')
        .replaceAll(']]>', '');

    /**
    @type {StyleRule[]}
    */
    const rules = [];
    let index = 0;

    while (index < text.length) {
        const open = text.indexOf('{', index);
        if (open === -1) break;

        const prelude = text.slice(index, open).trim();

        // At-rule: a statement (`@import ...;`) before the block belongs to it, a block at-rule is skipped whole.
        if (prelude.startsWith('@')) {
            const statement = prelude.indexOf(';');
            if (statement !== -1) {
                index += text.slice(index).indexOf(';') + 1;
                continue;
            }

            index = skipBlock(text, open);
            continue;
        }

        const close = skipBlock(text, open);
        const declarations = parseDeclarations(text.slice(open + 1, close - 1));
        index = close;
        if (declarations.size === 0) continue;

        for (const selector of splitOutside(prelude, ',')) {
            const trimmed = selector.trim();
            if (!trimmed) continue;
            rules.push({
                selector: trimmed,
                specificity: getSpecificity(trimmed),
                declarations,
            });
        }
    }

    return rules;
};

/**
 * Rules of every `<style>` of the document (`type` missing or `text/css`), in document order.
 *
 * @param {Document} doc
 * @returns {StyleRule[]}
 */
const getDocumentRules = (doc) =>
    [...doc.querySelectorAll('style')]
        .filter((style) => {
            const type = style.getAttribute('type');
            return !type || type.trim().toLowerCase() === 'text/css';
        })
        .flatMap((style) => parseStylesheet(style.textContent ?? ''));

/**
 * @param {Element} element
 * @param {string} selector
 * @returns {boolean}
 */
const isMatching = (element, selector) => {
    try {
        return element.matches(selector);
    } catch {
        return false;
    }
};

/**
 * Style reader of a document: the stylesheet is parsed once, the declarations of the rules of every element are
 * computed once.
 *
 * @param {Document} doc
 * @returns {StyleReader}
 */
export const createStyleReader = (doc) => {
    const rules = getDocumentRules(doc);

    /**
     * Winning `<style>` declaration of every property of an element.
     *
     * @type {WeakMap<Element, Map<string, Declaration>>}
     */
    const cache = new WeakMap();

    /**
     * @param {Element} element
     * @returns {Map<string, Declaration>}
     */
    const getRuleDeclarations = (element) => {
        const cached = cache.get(element);
        if (cached) return cached;

        /**
        @type {Map<string, Declaration & { specificity: number }>}
        */
        const winners = new Map();

        for (const { selector, specificity, declarations } of rules) {
            if (!isMatching(element, selector)) continue;

            // Rules come in document order: with the same importance and specificity the later one wins.
            for (const [name, declaration] of declarations) {
                const current = winners.get(name);
                const isWinner =
                    !current ||
                    (declaration.isImportant && !current.isImportant) ||
                    (declaration.isImportant === current.isImportant &&
                        specificity >= current.specificity);
                if (isWinner)
                    winners.set(name, { ...declaration, specificity });
            }
        }

        cache.set(element, winners);
        return winners;
    };

    return (element, name) => {
        const style = element.getAttribute('style');
        const inline = style ? parseDeclarations(style).get(name) : undefined;
        const rule =
            rules.length > 0
                ? getRuleDeclarations(element).get(name)
                : undefined;

        if (rule?.isImportant && !inline?.isImportant) return rule.value;
        if (inline) return inline.value;
        if (rule) return rule.value;

        const attribute = element.getAttribute(name);
        return attribute === null ? null : attribute.trim();
    };
};
