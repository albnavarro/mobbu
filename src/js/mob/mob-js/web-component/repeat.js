import { setParentRepeater } from '../modules/repeater/action/set/set-parent-repeater';
import { ATTR_MOBJS_REPEAT } from '../constant';

export const defineRepeatComponent = () => {
    customElements.define(
        'mobjs-repeat',
        class extends HTMLElement {
            constructor() {
                super();
                this.attachShadow({ mode: 'open' });
            }

            connectedCallback() {
                const host = /** @type {HTMLElement | undefined} */ (
                    this.shadowRoot?.host
                );

                if (!host?.dataset) return;

                const repeatId = host.getAttribute(ATTR_MOBJS_REPEAT) ?? '';
                setParentRepeater({ repeatId, host });
            }

            removeCustomComponent() {
                if (!this.shadowRoot) return;

                // eslint-disable-next-line unicorn/prefer-dom-node-remove
                this.parentElement?.removeChild(this);
            }
        }
    );
};
