import { destroyNestedInvalidate } from '../../../modules/invalidate/action/remove/remove-nested-invalidate';
import { destroyNestedRepeat } from '../../../modules/repeater/action/remove/remove-nested-repeat';
import { destroyComponentInsideNodeById } from './destroy-component-inside-node-by-id';

/**
 * Svuota un nodo che appartiene al componente `id`, nell'ordine di I8: moduli, poi componenti, poi DOM.
 *
 * - Moduli: repeat e invalidate con il contenitore nel nodo, dichiarati da `id` o dai suoi discendenti. Anche quelli
 *   non ancora inizializzati (INCOERENZA 77).
 * - Componenti: discendenti di `id` con l'elemento nel nodo.
 * - DOM: `textContent = ''`.
 *
 * Unica sequenza per tutti i percorsi che svuotano un nodo (ARCHITETTURA §11.1): rebuild dell'invalidate,
 * `clean` del repeat, `renderComponent` con `clean`, `removeDOM`. Saltare i moduli lascia vivi repeat/invalidate del
 * componente nel nodo: riscrivono nel nodo svuotato o lavorano su dati che non corrispondono più al DOM (INCOERENZA
 * 75).
 *
 * @param {object} params
 * @param {string} params.id - Componente a cui appartiene il nodo (scope dei moduli, padre dei componenti).
 * @param {HTMLElement} params.container - Nodo da svuotare.
 * @param {boolean} [params.includeContainer] - Distrugge anche il modulo il cui contenitore è il nodo stesso. `false`
 *   quando è il modulo stesso a svuotare il suo contenitore (rebuild dell'invalidate, `clean` del repeat).
 * @returns {void}
 */
export const clearNodeById = ({ id, container, includeContainer = true }) => {
    destroyNestedInvalidate({
        id,
        invalidateParent: container,
        includeParentElement: includeContainer,
    });

    destroyNestedRepeat({
        id,
        repeatParent: container,
        includeParentElement: includeContainer,
    });

    destroyComponentInsideNodeById({ id, containers: [container] });

    /**
     * Web component trick. Sure to delete host element.
     */
    container.textContent = '';
};
