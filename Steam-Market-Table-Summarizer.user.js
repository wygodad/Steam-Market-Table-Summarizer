// ==UserScript==
// @name         Steam Market Table Summarizer
// @namespace    Violentmonkey Scripts
// @match        https://steamcommunity.com/market/listings/*
// @grant        none
// @version      2.2.0
// @author       Cmdr Szarik
// @description  Sumy co 10 poziomów cenowych dla sprzedaży i kupna na Steam Market.
// @run-at       document-idle
// ==/UserScript==

(() => {
    'use strict';

    const GROUP = 10;
    const LARGE = 10;
    const motion = matchMedia('(prefers-reduced-motion: reduce)');

    // ============================================================
    // Wygląd dopasowany do nowego Steam Market
    // ============================================================

    const style = document.createElement('style');

    style.textContent = `
        table tbody tr.smts-row > td {
            padding: 0 !important;
            background: #233344 !important;
            border: none !important;
            height: auto !important;
        }

        .smts-bar {
            display: flex;
            align-items: baseline;
            gap: 8px;
            padding: 6px 10px;

            box-shadow:
                inset 0 1px #77caff29,
                inset 2px 0 #549ac4;

            background:
                linear-gradient(
                    95deg,
                    #31547166,
                    transparent 65%
                );

            color: #b6ccdf;
            font: 400 12px/16px "Motiva Sans", Arial, sans-serif;
            font-variant-numeric: tabular-nums;
            white-space: nowrap;

            transition: background-color 160ms ease;
        }

        .smts-bar:hover {
            background-color: #438dbe30;
        }

        .smts-range {
            margin-right: auto;
        }

        .smts-bar b {
            font-size: 13px;
            font-weight: 600;
            color: #83d2ff;
        }

        .smts-bar .smts-total {
            color: #e4f2ff;
        }

        .smts-label {
            border-left: 1px solid #aacfee40;
            padding-left: 10px;
        }

        table tbody tr td.smts-large {
            background: #234259 !important;
            box-shadow: inset 2px 0 #438eba;
        }

        table tbody tr td.smts-large,
        table tbody tr td.smts-large span {
            color: #9cdeff !important;
            font-weight: 600 !important;
            font-variant-numeric: tabular-nums;
        }

        @media (prefers-reduced-motion: reduce) {
            .smts-bar {
                transition: none;
            }
        }
    `;

    document.head.append(style);

    // ============================================================
    // Odczytywanie ilości
    // ============================================================

    function quantity(cell) {
        const value = cell.textContent
            .split('/')
            .pop()
            .trim();

        if (!/^(?:\d+|\d{1,3}(?:[\s,.'’]\d{3})+)$/.test(value)) {
            return null;
        }

        return Number(value.replace(/\D/g, ''));
    }

    // ============================================================
    // Tworzenie wiersza podsumowania
    // ============================================================

    function makeSummary(start, end, pl) {
        const tr = document.createElement('tr');
        tr.className = 'smts-row';

        const bar = document.createElement('div');
        bar.className = 'smts-bar';

        function part(tag, name, text) {
            const node = document.createElement(tag);

            node.className = name;
            node.textContent = text;

            bar.append(node);
        }

        part(
            'span',
            'smts-range',
            (pl ? 'Wiersze ' : 'Rows ') + start + '–' + end
        );

        part('b', 'smts-section', '');
        part('span', 'smts-label', pl ? 'Razem' : 'Total');
        part('b', 'smts-total', '');

        tr.insertCell().append(bar);

        return tr;
    }

    // ============================================================
    // Subtelne animacje zmian wartości
    // ============================================================

    function show(node, value, previous, animate) {
        if (node.textContent !== String(value)) {
            node.textContent = String(value);
        }

        if (
            !animate ||
            motion.matches ||
            previous == null ||
            value === previous
        ) {
            return;
        }

        // Wzrost - miętowy
        // Spadek - bursztynowy

        const tint = value > previous
            ? '#92efcb'
            : '#ffcc94';

        node.animate(
            [
                {
                    color: tint,
                    textShadow: '0 0 7px ' + tint + '88'
                },
                {
                    color: tint,
                    offset: 0.25
                },
                {
                    color: getComputedStyle(node).color,
                    textShadow: 'none'
                }
            ],
            {
                duration: 520,
                easing: 'ease-out'
            }
        );
    }

    // ============================================================
    // Historia wartości pomiędzy aktualizacjami Steama
    // ============================================================

    let page = location.pathname;

    const historyByTable = new Map();

    // ============================================================
    // Przetwarzanie tabeli
    // ============================================================

    function update(table, key, pl) {
        const body = table.tBodies[0];

        if (!body) return;

        const old = historyByTable.get(key) || [];

        const summaries = [];
        const rows = [];

        for (const row of body.rows) {
            if (row.classList.contains('smts-row')) {
                summaries.push(row);
                continue;
            }

            if (
                row.cells.length < 2 ||
                row.cells[0].tagName !== 'TD'
            ) {
                continue;
            }

            const cell = row.cells[row.cells.length - 1];

            const count = quantity(cell);

            cell.classList.toggle(
                'smts-large',
                count >= LARGE
            );

            if (count !== null) {
                rows.push({ row, count });
            }
        }

        const groups = [];

        let sum = 0;
        let total = 0;

        for (const [i, { row, count }] of rows.entries()) {
            total += count;
            sum += count;

            if ((i + 1) % GROUP) {
                continue;
            }

            const n = groups.length;

            const tr =
                summaries[n] ||
                makeSummary(
                    i + 2 - GROUP,
                    i + 1,
                    pl
                );

            const cell = tr.cells[0];

            if (cell.colSpan !== row.cells.length) {
                cell.colSpan = row.cells.length;
            }

            // Zachowujemy istniejący wiersz podsumowania.

            if (row.nextElementSibling !== tr) {
                row.after(tr);
            }

            // Animujemy wyłącznie zmienioną sekcję.

            show(
                tr.querySelector('.smts-section'),
                sum,
                old[n],
                true
            );

            // Suma narastająca bez animacji.

            show(
                tr.querySelector('.smts-total'),
                total,
                null,
                false
            );

            groups.push(sum);

            sum = 0;
        }

        // Usuwamy wyłącznie nadmiarowe podsumowania.

        summaries
            .slice(groups.length)
            .forEach(tr => tr.remove());

        if (groups.length) {
            historyByTable.set(key, groups);
        }
    }

    // ============================================================
    // Wykrywanie tabel Steam Market
    // ============================================================

    function refresh() {
        observer.disconnect();

        try {
            if (page !== location.pathname) {
                historyByTable.clear();
                page = location.pathname;
            }

            const seen = new Map();

            for (const table of document.querySelectorAll('table')) {
                const header = table.tHead?.rows[0];

                if (!header) continue;

                const labels = Array.from(
                    header.cells,
                    c => c.textContent.trim().toLowerCase()
                );

                if (
                    !['cena', 'price'].includes(labels[0]) ||
                    !['liczba', 'ilość', 'quantity'].includes(
                        labels.at(-1)
                    )
                ) {
                    continue;
                }

                const signature = labels.join('|');

                const index = seen.get(signature) || 0;

                seen.set(signature, index + 1);

                update(
                    table,
                    signature + '#' + index,
                    labels[0] === 'cena'
                );
            }
        } finally {
            observer.observe(
                document.body,
                {
                    subtree: true,
                    childList: true,
                    characterData: true
                }
            );
        }
    }

    // ============================================================
    // Automatyczne aktualizacje bez opóźnienia
    // ============================================================

    const observer = new MutationObserver(changes => {
        for (const change of changes) {
            const el = change.target.nodeType === 1
                ? change.target
                : change.target.parentElement;

            if (
                el?.closest('table') ||
                Array.from(change.addedNodes).some(node =>
                    node.nodeType === 1 &&
                    (
                        node.matches('table') ||
                        node.querySelector('table')
                    )
                )
            ) {
                refresh();
                return;
            }
        }
    });

    refresh();

})();
