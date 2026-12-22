/**
@type{Set<() => any>}
*/
const setTimeoutQueue = new Set();

/**
 * Esegue le funzioni prenotate.
 *
 * - Lavoriamo su una copia della coda, ripulita prima di eseguirla: una funzione prenotata durante il giro va al loop
 *   successivo.
 * - `try/finally`, non `try/catch`: un errore in una funzione non viene intercettato, resta visibile come errore non
 *   gestito. Le funzioni rimaste non vanno però perse: tornano in coda, davanti a quelle prenotate nel frattempo, e
 *   girano al loop successivo. Senza, gli store che le avevano prenotate restavano bloccati per sempre (`computedRunning`
 *   alzato, voce orfana in `waitMap`: INCOERENZA 93).
 *
 * @returns {void}
 */
const runQueue = () => {
    const current = [...setTimeoutQueue];
    setTimeoutQueue.clear();

    let fired = 0;

    try {
        for (const fn of current) {
            fired++;
            fn();
        }
    } finally {
        /**
         * Giro interrotto da un errore: `fired` conta anche la funzione che ha lanciato, che non torna in coda.
         */
        const remaining = current.slice(fired);

        if (remaining.length > 0) {
            const added = [...setTimeoutQueue];
            setTimeoutQueue.clear();

            for (const fn of [...remaining, ...added]) {
                setTimeoutQueue.add(fn);
            }

            /**
             * Se durante il giro è stata prenotata una funzione il timeout esiste già.
             */
            if (added.length === 0) setTimeout(runQueue, 0);
        }
    }
};

/**
 * @param {() => void} fn
 * @returns {void}
 */
export const useNextLoop = (fn) => {
    setTimeoutQueue.add(fn);

    if (setTimeoutQueue.size === 1) {
        setTimeout(runQueue, 0);
    }
};
