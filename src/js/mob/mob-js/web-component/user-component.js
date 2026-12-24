import { MobCore } from '../../mob-core';
import {
    ATTR_BIND_EVENTS,
    ATTR_BIND_REFS_ID,
    ATTR_BIND_REFS_NAME,
    ATTR_CHILD_REPEATID,
    ATTR_CURRENT_LIST_VALUE,
    ATTR_BIND_PROPS,
    ATTR_INSTANCENAME,
    ATTR_KEY,
    ATTR_PROPS,
    ATTR_REPEATER_PROP_BIND,
    ATTR_SLOT_POSITION_NAME,
    ATTR_WEAK_BIND_EVENTS,
    ATTR_BIND_EFFECT_INSTANCE,
} from '../constant';
import {
    addUserPlaceholder,
    removeUserPlaceholder,
} from '../modules/user-component';

/**
 * @param {{ [key: string]: import('../main-store/type').ComponentListMap }} componentList
 */
export const defineUserComponent = (componentList) => {
    for (const [key, value] of Object.entries(componentList)) {
        const {
            connectedCallback: _connectedCallback,
            disconnectedCallback: _disconnectedCallback,
            adoptedCallback: _adoptedCallback,
            attributeChangedCallback: _attributeChangedCallback,
            style,
            attributeToObserve,
        } = value.componentParams;

        customElements.define(
            key,
            class extends HTMLElement {
                static get observedAttributes() {
                    return attributeToObserve;
                }

                /**
                 * @type {string}
                 */
                #componentname;

                /**
                 * @type {string}
                 */
                #componentId;

                /**
                 * @type {import('../type').ComponentPropsType<
                 *     import('../type').MobComponentMap,
                 *     import('../type').MobComponentMap
                 * >}
                 */
                #params;

                /**
                 * @type {boolean}
                 */
                #isPlaceholder;

                /**
                 * @type {string | undefined | null}
                 */
                #instanceName;

                /**
                 * @type {string | undefined | null}
                 */
                #staticPropsId;

                /**
                 * @type {string | undefined | null}
                 */
                #dynamicPropsId;

                /**
                 * @type {string | undefined | null}
                 */
                #bindEventsId;

                /**
                 * @type {string}
                 */
                #dynamicPropsFromSlotId;

                /**
                 * @type {string}
                 */
                #propsFromSlotId;

                /**
                 * @type {string | undefined | null}
                 */
                #currentRepeatValueId;

                /**
                 * @type {string | undefined | null}
                 */
                #slotPosition;

                /**
                 * `<slot>` dello shadow root: mostra il contenuto light dell'elemento.
                 *
                 * @type {HTMLSlotElement | undefined}
                 */
                #contentSlot;

                /**
                 * @type {string | undefined | null}
                 */
                #currentKey;

                /**
                 * @type {string | undefined | null}
                 */
                #componentRepeatId;

                /**
                 * @type {string | undefined | null}
                 */
                #delegateEventId;

                /**
                 * @type {string | undefined | null}
                 */
                #repeatPropBind;

                /**
                 * @type {string | undefined | null}
                 */
                #bindRefId;

                /**
                 * @type {string | undefined | null}
                 */
                #bindRefName;

                /**
                 * @type {string | undefined | null}
                 */
                #bindEffectInstance;

                constructor() {
                    super();

                    this.attachShadow({ mode: 'open' });
                    this.active = false;
                    this.#componentId = MobCore.getUniqueId();
                    // @ts-ignore
                    this.#params = {};
                    this.#componentname = key;

                    // Default symbols without attribute
                    this.#isPlaceholder = true;
                    this.isUserComponent = true;
                    this.#dynamicPropsFromSlotId = '';
                    this.#propsFromSlotId = '';

                    /**
                    Host and shadow root exist
                    */
                    const host = this.shadowRoot?.host;
                    if (!host || !this.shadowRoot) return;

                    /**
                    Append customs style
                    */
                    if (style) {
                        const styleTag = document.createElement('style');
                        styleTag.textContent = style;
                        this.shadowRoot.append(styleTag);
                    }

                    /**
                    Slot content is accessible by external javascript.
                    */
                    const slot = document.createElement('slot');

                    /**
                     * Un segnaposto non mostra il suo contenuto (INCOERENZA 76).
                     *
                     * - Il contenuto light di un segnaposto è destinato allo slot del componente reale: mostrarlo prima è
                     *   un frame non stilizzato, visibile se il parse attende (funzione-componente async, onMount async
                     *   con scoped). Un segnaposto con slot con nome è già spostato nello slot del padre.
                     * - Si nasconde il `<slot>` interno, non l'host: nessun attributo cambia, quindi niente passa al
                     *   componente reale con `transferAllAttributes`.
                     * - Ogni elemento nasce segnaposto; il contenuto torna visibile quando l'elemento diventa il
                     *   componente reale (`disablePlaceHolderState`, `initializeCustomComponent`).
                     */
                    slot.style.display = 'none';
                    this.#contentSlot = slot;
                    this.shadowRoot.append(slot);
                }

                /**
                 * Mostra il contenuto light: l'elemento non è più un segnaposto.
                 *
                 * @returns {void}
                 */
                #showContent() {
                    if (this.#contentSlot) this.#contentSlot.style.display = '';
                }

                getComponentName() {
                    return this.#componentname;
                }

                /**
                 * @param {string} value
                 */
                setId(value) {
                    this.#componentId = value;
                }

                getId() {
                    return this.#componentId;
                }

                getIsPlaceholder() {
                    return this.#isPlaceholder;
                }

                getInstanceName() {
                    return this.#instanceName;
                }

                getStaticPropsId() {
                    return this.#staticPropsId;
                }

                getDynamicPropsid() {
                    return this.#dynamicPropsId;
                }

                getBindEventsId() {
                    return this.#bindEventsId;
                }

                getCurrentKey() {
                    return this.#currentKey;
                }

                /**
                 * @param {string} value
                 */
                setDynamicPropsFromSlotId(value) {
                    this.#dynamicPropsFromSlotId = value;
                }

                getDynamicPropsFromSlotId() {
                    return this.#dynamicPropsFromSlotId;
                }

                /**
                 * @param {string} value
                 */
                setPropsFromSlotId(value) {
                    this.#propsFromSlotId = value;
                }

                getPropsFromSlotId() {
                    return this.#propsFromSlotId;
                }

                /**
                 * @param {any} value
                 */
                setRepeatValue(value) {
                    this.#currentRepeatValueId = value;
                }

                getRepeatValue() {
                    return this.#currentRepeatValueId;
                }

                getSlotPosition() {
                    return this.#slotPosition;
                }

                getDelegateEventId() {
                    return this.#delegateEventId;
                }

                getRepeaterPropBind() {
                    return this.#repeatPropBind;
                }

                /**
                 * @param {string} value
                 */
                setRepeaterPropBind(value) {
                    this.#repeatPropBind = value;
                }

                getComponentRepeatId() {
                    return this.#componentRepeatId;
                }

                getBindRefId() {
                    return this.#bindRefId;
                }

                getBindRefName() {
                    return this.#bindRefName;
                }

                getBindEffectInstance() {
                    return this.#bindEffectInstance;
                }

                resetParams() {
                    this.active = false;
                    this.#componentId = '';
                    // @ts-ignore
                    this.#params = {};
                }

                /**
                 * Disable placeholder state before add to DOM
                 *
                 * @returns Void
                 */
                disablePlaceHolderState() {
                    this.#isPlaceholder = false;
                    this.#showContent();
                }

                /**
                 * Add params after web component ( not placeholder ) is added to DOM.
                 *
                 * @param {import('../type').ComponentPropsType<
                 *     import('../type').MobComponentMap,
                 *     import('../type').MobComponentMap
                 * >} data
                 */
                initializeCustomComponent(data) {
                    if (this.active) return;

                    this.active = true;
                    this.#componentId = data.id;
                    this.#params = data;
                    this.#isPlaceholder = false;
                    this.#showContent();

                    // First connected callback when web-component is initialized
                    _connectedCallback?.({
                        context: this,
                        params: this.#params,
                    });
                }

                connectedCallback() {
                    const host = this.shadowRoot?.host;
                    if (!host) return;

                    /**
                     * Placeholder component
                     */
                    if (this.#isPlaceholder) {
                        /**
                        Get all attribute
                        */
                        [
                            this.#instanceName,
                            this.#staticPropsId,
                            this.#dynamicPropsId,
                            this.#currentKey,
                            this.#bindEventsId,
                            this.#currentRepeatValueId,
                            this.#slotPosition,
                            this.#componentRepeatId,
                            this.#delegateEventId,
                            this.#repeatPropBind,
                            this.#bindRefId,
                            this.#bindRefName,
                            this.#bindEffectInstance,
                        ] = [
                            ATTR_INSTANCENAME,
                            ATTR_PROPS,
                            ATTR_BIND_PROPS,
                            ATTR_KEY,
                            ATTR_BIND_EVENTS,
                            ATTR_CURRENT_LIST_VALUE,
                            ATTR_SLOT_POSITION_NAME,
                            ATTR_CHILD_REPEATID,
                            ATTR_WEAK_BIND_EVENTS,
                            ATTR_REPEATER_PROP_BIND,
                            ATTR_BIND_REFS_ID,
                            ATTR_BIND_REFS_NAME,
                            ATTR_BIND_EFFECT_INSTANCE,
                        ].map(
                            (attribute) => host.getAttribute(attribute) ?? ''
                        );

                        // @ts-ignore
                        addUserPlaceholder(host);
                    }

                    /**
                     * Component to render
                     */
                    if (!this.#isPlaceholder) {
                        /**
                         * Get special modules like bindEffectFrom Instance.
                         */
                        [this.#bindEffectInstance] = [
                            ATTR_BIND_EFFECT_INSTANCE,
                        ].map(
                            (attribute) => host.getAttribute(attribute) ?? ''
                        );
                    }
                }

                /**
                 * Native callback, fired also when the node is only moved ( keyed repeat, pin, manual move ): at this
                 * point a move and a destroy look the same.
                 *
                 * - The component is not touched here, see `removeCustomComponent`.
                 */
                disconnectedCallback() {
                    if (!this.shadowRoot) return;
                    const host = this.shadowRoot?.host;

                    removeUserPlaceholder(
                        /** @type {import('./type').UserComponent} */ (host)
                    );
                }

                /**
                 * The component is destroyed: every destroy goes through here ( `removeAndDestroyById` ).
                 *
                 * - Fire the user `disconnectedCallback` once, with the node already detached.
                 * - Not active before the callback: a callback that removes its own component does not fire it again.
                 * - An error in the callback does not stop the destroy.
                 */
                removeCustomComponent() {
                    if (!this.shadowRoot || !this.active) return;

                    // eslint-disable-next-line unicorn/prefer-dom-node-remove
                    this.parentElement?.removeChild(this);
                    this.active = false;

                    try {
                        _disconnectedCallback?.({
                            context: this,
                            params: this.#params,
                        });
                    } catch (error) {
                        console.error(
                            `[MobJs] disconnectedCallback error for ${this.#componentname}:${this.#componentId}:`,
                            error
                        );
                    }

                    this.resetParams();
                }

                adoptedCallback() {
                    if (!this.shadowRoot || !this.active) return;

                    _adoptedCallback?.({
                        context: this,
                        params: this.#params,
                    });
                }

                /**
                 * @param {string} name
                 * @param {any} oldValue
                 * @param {any} newValue
                 */
                attributeChangedCallback(name, oldValue, newValue) {
                    if (!this.shadowRoot || !this.active) return;

                    /**
                     * Fire custom attribute change ( not id )
                     */
                    _attributeChangedCallback?.({
                        name,
                        oldValue,
                        newValue,
                        context: this,
                        params: this.#params,
                    });
                }
            }
        );
    }
};
