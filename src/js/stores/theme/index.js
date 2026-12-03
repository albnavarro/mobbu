import { MobCore } from '@mobCore';

/**
 * @import {MobStoreParams} from '@mobStoreType'
 */

/**
 * Theme written on `<html data-theme>` (`docs/index.html` starts with `light`).
 *
 * @returns {import('./type').ThemeName}
 */
const getDocumentTheme = () =>
    document.documentElement.dataset['theme'] === 'dark' ? 'dark' : 'light';

/**
 * Current color theme, updated by `setTheme` (`@componentLibs/utils/theme-color`). Bind it to a component
 * (`bindStore: themeStore`) to react to a theme change with `getBoundedProxi().theme`.
 */
export const themeStore = MobCore.createStore(
    /**
    @type {MobStoreParams<import('./type').ThemeStore>}
    */
    ({
        theme: {
            __value: getDocumentTheme(),
            __type: String,
            __validate: (value) => value === 'light' || value === 'dark',
            __strict: true,
        },
    })
);
