// ==UserScript==
// @name         RustHelp - Tradable Inventory
// @namespace    https://rusthelp.com/
// @version      2.0.0
// @description  Adds a Tradable filter to RustHelp inventory and recalculates item count and value.
// @match        https://rusthelp.com/inventory/me*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
    'use strict';

    const SCRIPT_PREFIX = '[RustHelp Tradable]';

    const CHECKBOX_ID = 'vm-rusthelp-tradable';
    const HIDDEN_CLASS = 'vm-rusthelp-non-tradable';

    /*
     * Potwierdzone niesprzedawalne elementy.
     *
     * To są SLUGI, a nie data-index.
     * Kolejność elementów na stronie może się dowolnie zmieniać.
     */
    const NON_TRADABLE_SLUGS = new Set([
        'storage-box-pack',
        'arctic-pack',
        'brutalist-building-skin',
        'frontier-decor-pack',
        'jungle-pack',
        'space-station-building-skin',
        'wallpaper-starter-pack',
        'frontiersman-pack',
        'nomad-outfit',
        'weapon-racks',
        'space-lr-300-assault-rifle',
        'industrial-lights',
        'sofa-pattern'
    ]);

    /*
     * Dodatkowe kryterium:
     *
     * isDlc === true
     *
     * RustHelp sam przekazuje tę informację w danych inventory.
     * DLC nie traktujemy jako przedmiotu sprzedawalnego na Steam Market.
     */
    const USE_DLC_FLAG = true;

    /*
     * Jeżeli RustHelp nie ma ceny dla danego elementu,
     * nie uwzględniamy go jako marketowego.
     *
     * Zapobiega to np. wrzucaniu do "Tradable" dropów / trophy
     * bez ceny rynkowej.
     */
    const REQUIRE_MARKET_PRICE = true;

    const state = {
        enabled: false,

        skins: null,
        tradableSkins: [],
        tradableSlugs: new Set(),

        refreshQueued: false
    };


    // ========================================================================
    // CSS
    // ========================================================================

    function injectStyle() {
        if (document.getElementById('vm-rusthelp-tradable-style')) {
            return;
        }

        const style = document.createElement('style');

        style.id = 'vm-rusthelp-tradable-style';

        style.textContent = `
            .${HIDDEN_CLASS} {
                display: none !important;
            }
        `;

        document.head.appendChild(style);
    }


    // ========================================================================
    // Next.js inventory data
    // ========================================================================

    /*
     * Wyciąga kompletną tablicę JSON zaczynającą się od znaku "[".
     *
     * Jest potrzebne dlatego, że payload Next.js zawiera znacznie więcej
     * danych niż samo inventory.
     */
    function extractJsonArray(text, arrayStart) {
        let depth = 0;
        let inString = false;
        let escaped = false;

        for (let i = arrayStart; i < text.length; i++) {
            const char = text[i];

            if (inString) {
                if (escaped) {
                    escaped = false;
                } else if (char === '\\') {
                    escaped = true;
                } else if (char === '"') {
                    inString = false;
                }

                continue;
            }

            if (char === '"') {
                inString = true;
                continue;
            }

            if (char === '[') {
                depth++;
                continue;
            }

            if (char === ']') {
                depth--;

                if (depth === 0) {
                    return text.slice(arrayStart, i + 1);
                }
            }
        }

        return null;
    }


    /*
     * Pobiera payloady React Flight / Next.js.
     */
    function getNextPayloads() {
        const payloads = [];

        /*
         * Najprostszy wariant:
         *
         * Next.js pozostawia dane w window.__next_f.
         */
        if (Array.isArray(window.__next_f)) {
            for (const entry of window.__next_f) {
                if (
                    Array.isArray(entry) &&
                    typeof entry[1] === 'string'
                ) {
                    payloads.push(entry[1]);
                }
            }
        }

        /*
         * Fallback:
         *
         * czytamy bezpośrednio <script> zawierające:
         *
         * self.__next_f.push(...)
         */
        const prefix = 'self.__next_f.push(';

        for (const script of document.scripts) {
            const text = script.textContent;

            if (!text || !text.includes(prefix)) {
                continue;
            }

            const start = text.indexOf(prefix);

            if (start === -1) {
                continue;
            }

            const end = text.lastIndexOf(')');

            if (end === -1) {
                continue;
            }

            try {
                const jsonText = text.slice(
                    start + prefix.length,
                    end
                );

                const entry = JSON.parse(jsonText);

                if (
                    Array.isArray(entry) &&
                    typeof entry[1] === 'string'
                ) {
                    payloads.push(entry[1]);
                }
            } catch {
                // To może być inny typ __next_f.push().
            }
        }

        return payloads;
    }


    /*
     * Znajduje pełne inventory.
     *
     * Nie czytamy kafelków z DOM, ponieważ RustHelp korzysta
     * z React Virtuoso i DOM zawiera jedynie aktualnie
     * wyrenderowany fragment listy.
     */
    function findInventoryData() {
        const payloads = getNextPayloads();

        let bestCandidate = null;

        for (const payload of payloads) {
            const marker = '"skins":[';

            let searchFrom = 0;

            while (true) {
                const markerPosition = payload.indexOf(
                    marker,
                    searchFrom
                );

                if (markerPosition === -1) {
                    break;
                }

                const arrayStart =
                    markerPosition +
                    marker.length -
                    1;

                const jsonArray = extractJsonArray(
                    payload,
                    arrayStart
                );

                if (jsonArray) {
                    try {
                        const candidate =
                            JSON.parse(jsonArray);

                        if (
                            Array.isArray(candidate) &&
                            candidate.length > 0 &&
                            candidate[0] &&
                            typeof candidate[0] === 'object' &&
                            'slug' in candidate[0] &&
                            'quantity' in candidate[0] &&
                            'pricePerItem' in candidate[0]
                        ) {
                            /*
                             * Jeżeli Next zawiera więcej niż jedną
                             * tablicę skins, wybieramy największą.
                             */
                            if (
                                !bestCandidate ||
                                candidate.length >
                                bestCandidate.length
                            ) {
                                bestCandidate = candidate;
                            }
                        }
                    } catch (error) {
                        console.debug(
                            SCRIPT_PREFIX,
                            'Candidate JSON parse failed:',
                            error
                        );
                    }
                }

                searchFrom =
                    markerPosition +
                    marker.length;
            }
        }

        return bestCandidate;
    }


    // ========================================================================
    // Tradability
    // ========================================================================

    function hasUsablePrice(skin) {
        if (
            skin.pricePerItem === null ||
            skin.pricePerItem === undefined ||
            skin.pricePerItem === ''
        ) {
            return false;
        }

        return Number.isFinite(
            Number(skin.pricePerItem)
        );
    }


    function isTradable(skin) {
        if (!skin || !skin.slug) {
            return false;
        }

        /*
         * 1. Konkretne potwierdzone wyjątki.
         */
        if (
            NON_TRADABLE_SLUGS.has(
                skin.slug
            )
        ) {
            return false;
        }

        /*
         * 2. Informacja dostarczona przez RustHelp.
         */
        if (
            USE_DLC_FLAG &&
            skin.isDlc === true
        ) {
            return false;
        }

        /*
         * 3. Bez ceny rynkowej nie liczymy przedmiotu
         *    do marketowego inventory.
         */
        if (
            REQUIRE_MARKET_PRICE &&
            !hasUsablePrice(skin)
        ) {
            return false;
        }

        return true;
    }


    function buildTradableInventory() {
        if (!state.skins) {
            return;
        }

        state.tradableSkins =
            state.skins.filter(isTradable);

        state.tradableSlugs =
            new Set(
                state.tradableSkins.map(
                    skin => skin.slug
                )
            );

        console.log(
            SCRIPT_PREFIX,
            `Inventory: ${state.skins.length} entries`
        );

        console.log(
            SCRIPT_PREFIX,
            `Tradable: ${state.tradableSkins.length} entries`
        );
    }


    // ========================================================================
    // Prices / quantities
    // ========================================================================

    function getQuantity(skin) {
        const quantity =
            Number(skin.quantity);

        if (
            !Number.isFinite(quantity) ||
            quantity <= 0
        ) {
            return 1;
        }

        return quantity;
    }


    function getStackValue(skin) {
        /*
         * RustHelp czasami udostępnia gotową wartość całego stacka.
         */
        if (
            skin.priceEntireStack !== null &&
            skin.priceEntireStack !== undefined
        ) {
            const fullPrice =
                Number(skin.priceEntireStack);

            if (Number.isFinite(fullPrice)) {
                return fullPrice;
            }
        }

        const unitPrice =
            Number(skin.pricePerItem);

        if (!Number.isFinite(unitPrice)) {
            return 0;
        }

        return (
            unitPrice *
            getQuantity(skin)
        );
    }


    function calculateTradableStats() {
        let physicalItems = 0;
        let value = 0;

        for (
            const skin
            of state.tradableSkins
        ) {
            physicalItems +=
                getQuantity(skin);

            value +=
                getStackValue(skin);
        }

        return {
            /*
             * Odpowiednik:
             *
             * 785 ITEMS
             *
             * czyli liczba wpisów / stacków.
             */
            entries:
                state.tradableSkins.length,

            /*
             * Odpowiednik:
             *
             * 1018 items
             *
             * czyli quantity zsumowane ze wszystkich stacków.
             */
            physicalItems,

            value
        };
    }


    // ========================================================================
    // Native RustHelp filters
    // ========================================================================

    function findLabelByText(text) {
        return Array.from(
            document.querySelectorAll('label')
        ).find(
            label =>
                label.textContent
                    .trim() === text
        );
    }


    function isShowDropsEnabled() {
        const label =
            findLabelByText('Show Drops');

        if (!label) {
            return false;
        }

        const container =
            label.parentElement;

        const checkbox =
            container?.querySelector(
                '[role="checkbox"]'
            );

        return (
            checkbox?.getAttribute(
                'aria-checked'
            ) === 'true'
        );
    }


    function getSearchQuery() {
        const inputs =
            document.querySelectorAll(
                'input[placeholder="Search skins..."]'
            );

        for (const input of inputs) {
            if (input.value.trim()) {
                return input.value
                    .trim()
                    .toLowerCase();
            }
        }

        return '';
    }


    function skinMatchesSearch(
        skin,
        query
    ) {
        if (!query) {
            return true;
        }

        const name =
            String(skin.name || '')
                .toLowerCase();

        const slug =
            String(skin.slug || '')
                .toLowerCase();

        return (
            name.includes(query) ||
            slug.includes(query)
        );
    }


    function getVisibleTradableCount() {
        const query =
            getSearchQuery();

        const showDrops =
            isShowDropsEnabled();

        return state.tradableSkins
            .filter(skin => {
                if (
                    !showDrops &&
                    skin.isTwitchDrop === true
                ) {
                    return false;
                }

                return skinMatchesSearch(
                    skin,
                    query
                );
            })
            .length;
    }


    // ========================================================================
    // Card identification
    // ========================================================================

    function getSlugFromCard(card) {
        /*
         * Najlepsze źródło:
         *
         * data-rybbit-prop-skin="storage-box-pack"
         */
        const trackedLink =
            card.querySelector(
                'a[data-rybbit-prop-skin]'
            );

        if (trackedLink) {
            const slug =
                trackedLink.getAttribute(
                    'data-rybbit-prop-skin'
                );

            if (slug) {
                return slug;
            }
        }

        /*
         * Fallback:
         *
         * href="/skins/storage-box-pack"
         */
        const link =
            card.querySelector(
                'a[href^="/skins/"]'
            );

        if (!link) {
            return null;
        }

        const href =
            link.getAttribute('href');

        if (!href) {
            return null;
        }

        return href
            .replace(/^\/skins\//, '')
            .replace(/\/.*$/, '')
            .trim();
    }


    function updateCards() {
        const cards =
            document.querySelectorAll(
                '.virtuoso-grid-item'
            );

        for (const card of cards) {
            /*
             * Filtr wyłączony:
             * zawsze odkrywamy element.
             */
            if (!state.enabled) {
                card.classList.remove(
                    HIDDEN_CLASS
                );

                continue;
            }

            const slug =
                getSlugFromCard(card);

            /*
             * Jeżeli nie potrafimy zidentyfikować elementu,
             * nie chowamy go "w ciemno".
             */
            if (!slug) {
                card.classList.remove(
                    HIDDEN_CLASS
                );

                continue;
            }

            const tradable =
                state.tradableSlugs.has(
                    slug
                );

            card.classList.toggle(
                HIDDEN_CLASS,
                !tradable
            );
        }
    }


    // ========================================================================
    // DOM value overrides
    // ========================================================================

    function setOverride(
        element,
        text
    ) {
        if (!element) {
            return;
        }

        /*
         * Jeżeli React zmienił wartość strony podczas działania
         * naszego filtra, zachowujemy nową wartość jako oryginalną.
         */
        const previousSynthetic =
            element.dataset.vmSyntheticText;

        if (
            element.dataset.vmOriginalText !== undefined &&
            previousSynthetic !== undefined &&
            element.textContent !==
                previousSynthetic
        ) {
            element.dataset.vmOriginalText =
                element.textContent;
        }

        if (
            element.dataset.vmOriginalText ===
            undefined
        ) {
            element.dataset.vmOriginalText =
                element.textContent;
        }

        if (
            element.textContent !== text
        ) {
            element.textContent = text;
        }

        element.dataset.vmSyntheticText =
            text;
    }


    function restoreOverrides() {
        const elements =
            document.querySelectorAll(
                '[data-vm-original-text]'
            );

        for (const element of elements) {
            const original =
                element.dataset.vmOriginalText;

            if (
                original !== undefined &&
                element.textContent !== original
            ) {
                element.textContent =
                    original;
            }

            delete element.dataset
                .vmOriginalText;

            delete element.dataset
                .vmSyntheticText;
        }
    }


    function findLeafElement(
        selector,
        regex
    ) {
        const elements =
            document.querySelectorAll(
                selector
            );

        for (const element of elements) {
            if (
                element.children.length >
                0
            ) {
                continue;
            }

            const text =
                element.textContent
                    .trim();

            if (regex.test(text)) {
                return element;
            }
        }

        return null;
    }


    // ========================================================================
    // 785 ITEMS / Showing 235 of 785
    // ========================================================================

    function updateInventoryCounters(
        stats
    ) {
        const header =
            findLeafElement(
                'h1,h2,h3,p,span,div',
                /^\d+\s+Items$/i
            );

        if (header) {
            setOverride(
                header,
                `${stats.entries} Items`
            );
        }

        const showing =
            findLeafElement(
                'p,span,div',
                /^Showing\s+\d+\s+of\s+\d+$/i
            );

        if (showing) {
            const visible =
                getVisibleTradableCount();

            setOverride(
                showing,
                `Showing ${visible} of ${stats.entries}`
            );
        }
    }


    // ========================================================================
    // Inventory Value
    // ========================================================================

    function formatMainPrice(value) {
        return new Intl.NumberFormat(
            'pl-PL',
            {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2
            }
        ).format(value) + ' zł';
    }


    function formatHeaderPrice(value) {
        /*
         * Górny pasek RustHelp używa formatu:
         *
         * 4,160.74 zł
         *
         * zamiast polskiego:
         *
         * 4 160,74 zł
         */
        return new Intl.NumberFormat(
            'en-US',
            {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2
            }
        ).format(value) + ' zł';
    }


    function updateMainInventoryValue(
        stats
    ) {
        const labels =
            document.querySelectorAll(
                'span,p,div'
            );

        let label = null;

        for (const element of labels) {
            if (
                element.children.length === 0 &&
                element.textContent.trim() ===
                    'Inventory Value'
            ) {
                label = element;
                break;
            }
        }

        if (!label) {
            return;
        }

        let container =
            label.parentElement;

        /*
         * Szukamy wartości w kilku poziomach panelu.
         */
        for (
            let level = 0;
            level < 5 && container;
            level++
        ) {
            const candidates =
                container.querySelectorAll(
                    'span,p,div'
                );

            for (const candidate of candidates) {
                if (
                    candidate === label ||
                    candidate.children.length >
                        0
                ) {
                    continue;
                }

                const text =
                    candidate.textContent
                        .trim();

                /*
                 * Sama cena, np.:
                 *
                 * 4 160,74 zł
                 */
                if (
                    /^[\d\s., ]+\s*zł$/i
                        .test(text)
                ) {
                    setOverride(
                        candidate,
                        formatMainPrice(
                            stats.value
                        )
                    );

                    return;
                }
            }

            container =
                container.parentElement;
        }
    }


    // ========================================================================
    // Top-right:
    //
    // Szarik
    // 1018 items — 4,160.74 zł
    // ========================================================================

    function updateHeaderSummary(
        stats
    ) {
        const summary =
            findLeafElement(
                'span,p,div',
                /^\d+\s+items\s+[—-]\s+[\d\s., ]+\s*zł$/i
            );

        if (!summary) {
            return;
        }

        setOverride(
            summary,
            `${stats.physicalItems} items — ${formatHeaderPrice(stats.value)}`
        );
    }


    // ========================================================================
    // Tradable checkbox
    // ========================================================================

    function setCheckboxVisualState() {
        const wrapper =
            document.getElementById(
                CHECKBOX_ID
            );

        if (!wrapper) {
            return;
        }

        const box =
            wrapper.querySelector(
                '[role="checkbox"]'
            );

        if (!box) {
            return;
        }

        box.setAttribute(
            'aria-checked',
            state.enabled
                ? 'true'
                : 'false'
        );

        if (state.enabled) {
            wrapper.setAttribute(
                'data-checked',
                ''
            );

            box.setAttribute(
                'data-checked',
                ''
            );

            wrapper.setAttribute(
                'data-headlessui-state',
                'checked'
            );

            box.setAttribute(
                'data-headlessui-state',
                'checked'
            );
        } else {
            wrapper.removeAttribute(
                'data-checked'
            );

            box.removeAttribute(
                'data-checked'
            );

            wrapper.setAttribute(
                'data-headlessui-state',
                ''
            );

            box.setAttribute(
                'data-headlessui-state',
                ''
            );
        }
    }


    function toggleTradable() {
        if (!state.skins) {
            console.warn(
                SCRIPT_PREFIX,
                'Inventory data is not loaded yet.'
            );

            return;
        }

        state.enabled =
            !state.enabled;

        setCheckboxVisualState();

        refresh();
    }


    function ensureTradableCheckbox() {
        if (
            document.getElementById(
                CHECKBOX_ID
            )
        ) {
            return true;
        }

        /*
         * Wstawiamy checkbox za:
         *
         * Show Full Stack Price
         */
        const fullStackLabel =
            findLabelByText(
                'Show Full Stack Price'
            );

        if (!fullStackLabel) {
            return false;
        }

        const template =
            fullStackLabel.parentElement;

        const parent =
            template?.parentElement;

        if (!template || !parent) {
            return false;
        }

        /*
         * Klonujemy istniejący checkbox RustHelp,
         * żeby wyglądał dokładnie jak natywny.
         *
         * Event listenery Reacta NIE są klonowane,
         * więc możemy bezpiecznie obsłużyć go sami.
         */
        const wrapper =
            template.cloneNode(true);

        wrapper.id =
            CHECKBOX_ID;

        wrapper.dataset.vmTradable =
            'true';

        /*
         * Usuwamy ID należące do HeadlessUI,
         * żeby nie tworzyć duplikatów.
         */
        wrapper
            .querySelectorAll('[id]')
            .forEach(element => {
                element.removeAttribute(
                    'id'
                );
            });

        const label =
            wrapper.querySelector(
                'label'
            );

        if (label) {
            label.textContent =
                'Tradable';

            label.removeAttribute(
                'for'
            );
        }

        const box =
            wrapper.querySelector(
                '[role="checkbox"]'
            );

        if (box) {
            box.setAttribute(
                'aria-checked',
                'false'
            );

            box.setAttribute(
                'tabindex',
                '0'
            );

            box.removeAttribute(
                'data-checked'
            );

            box.setAttribute(
                'data-headlessui-state',
                ''
            );
        }

        wrapper.removeAttribute(
            'data-checked'
        );

        wrapper.setAttribute(
            'data-headlessui-state',
            ''
        );

        /*
         * Kliknięcie.
         */
        wrapper.addEventListener(
            'click',
            event => {
                event.preventDefault();
                event.stopPropagation();

                toggleTradable();
            }
        );

        /*
         * Obsługa klawiatury.
         */
        wrapper.addEventListener(
            'keydown',
            event => {
                if (
                    event.key !== ' ' &&
                    event.key !== 'Enter'
                ) {
                    return;
                }

                event.preventDefault();
                event.stopPropagation();

                toggleTradable();
            }
        );

        parent.appendChild(wrapper);

        setCheckboxVisualState();

        return true;
    }


    // ========================================================================
    // Refresh
    // ========================================================================

    function refresh() {
        ensureTradableCheckbox();

        /*
         * Filtr kart działa niezależnie od statystyk.
         */
        updateCards();

        if (!state.enabled) {
            restoreOverrides();
            return;
        }

        if (!state.skins) {
            return;
        }

        const stats =
            calculateTradableStats();

        updateInventoryCounters(
            stats
        );

        updateMainInventoryValue(
            stats
        );

        updateHeaderSummary(
            stats
        );
    }


    function scheduleRefresh() {
        if (state.refreshQueued) {
            return;
        }

        state.refreshQueued = true;

        requestAnimationFrame(() => {
            state.refreshQueued =
                false;

            refresh();
        });
    }


    // ========================================================================
    // Load data
    // ========================================================================

    function tryLoadInventory() {
        const skins =
            findInventoryData();

        if (!skins) {
            return false;
        }

        state.skins =
            skins;

        buildTradableInventory();

        console.log(
            SCRIPT_PREFIX,
            'Inventory loaded successfully.'
        );

        return true;
    }


    // ========================================================================
    // Observers
    // ========================================================================

    /*
     * React Virtuoso cały czas usuwa i tworzy kafelki
     * podczas przewijania.
     *
     * Dlatego każdy nowy kafelek trzeba ponownie sprawdzić.
     */
    const observer =
        new MutationObserver(() => {
            scheduleRefresh();
        });

    observer.observe(
        document.body,
        {
            childList: true,
            subtree: true,

            /*
             * Potrzebne m.in. dla natywnych checkboxów.
             */
            attributes: true,
            attributeFilter: [
                'aria-checked',
                'data-headlessui-state',
                'data-checked'
            ]
        }
    );


    /*
     * Search skins...
     */
    document.addEventListener(
        'input',
        event => {
            if (
                event.target instanceof
                    HTMLInputElement &&
                event.target.placeholder ===
                    'Search skins...'
            ) {
                scheduleRefresh();
            }
        },
        true
    );


    /*
     * Show Drops itd. zmieniają się po kliknięciu.
     */
    document.addEventListener(
        'click',
        event => {
            const target =
                event.target;

            if (!(target instanceof Element)) {
                return;
            }

            const nativeControl =
                target.closest(
                    '[role="checkbox"]'
                );

            if (!nativeControl) {
                return;
            }

            /*
             * Nasz checkbox obsługuje się sam.
             */
            if (
                nativeControl.closest(
                    `#${CHECKBOX_ID}`
                )
            ) {
                return;
            }

            setTimeout(
                scheduleRefresh,
                0
            );
        },
        true
    );


    // ========================================================================
    // Init
    // ========================================================================

    function init() {
        injectStyle();

        let attempts = 0;

        const timer =
            setInterval(() => {
                attempts++;

                ensureTradableCheckbox();

                if (!state.skins) {
                    tryLoadInventory();
                }

                if (
                    state.skins &&
                    document.getElementById(
                        CHECKBOX_ID
                    )
                ) {
                    clearInterval(
                        timer
                    );

                    refresh();

                    return;
                }

                /*
                 * 20 sekund powinno być znacznie więcej
                 * niż potrzebuje Next.js.
                 */
                if (attempts >= 80) {
                    clearInterval(
                        timer
                    );

                    console.error(
                        SCRIPT_PREFIX,
                        'Could not initialize inventory data.'
                    );
                }
            }, 250);
    }


    init();

})();
