// ==UserScript==
// @name         Steam Market Table Summarizer
// @namespace    Violentmonkey Scripts
// @match        https://steamcommunity.com/market/listings/*
// @grant        none
// @version      2.1
// @author       Cmdr Szarik
// @description  Podsumowanie liczby elementów w tabelach Steam Market co 10 wierszy.
// ==/UserScript==

(function () {
    'use strict';

    const SUMMARY_CLASS = 'szarik-summary-row';
    const LARGE_STACK_CLASS = 'szarik-large-stack';

    const ROWS_PER_SECTION = 10;
    const LARGE_STACK_LIMIT = 10;

    let observer = null;
    let calculationQueued = false;


    // ============================================================
    // CSS
    // ============================================================

    function injectStyles() {
        if (document.getElementById('szarik-market-summary-style')) {
            return;
        }

        const style = document.createElement('style');

        style.id = 'szarik-market-summary-style';

        style.textContent = `
            .${SUMMARY_CLASS} {
                background-color: #303030 !important;
                color: #85ef06 !important;
                font-weight: bold !important;
                text-align: right !important;
            }

            .${SUMMARY_CLASS} td {
                padding: 5px !important;
                border-top: 1px solid #555 !important;
                background-color: #303030 !important;
                color: #85ef06 !important;
            }

            .${SUMMARY_CLASS} .szarik-total {
                color: #aaa !important;
                font-weight: normal !important;
            }

            td.${LARGE_STACK_CLASS} {
                background-color: #2a475e !important;
                color: #85ef06 !important;
            }
        `;

        document.head.appendChild(style);
    }


    // ============================================================
    // Helpers
    // ============================================================

    function normalizeText(text) {
        return String(text || '')
            .replace(/\s+/g, ' ')
            .trim()
            .toLowerCase();
    }


    function parseCount(text) {
        let rawText = String(text || '').trim();

        // Zachowanie starego skryptu:
        // jeśli Steam pokaże X / Y, bierzemy prawą wartość.
        if (rawText.includes('/')) {
            const parts = rawText.split('/');
            rawText = parts[parts.length - 1];
        }

        const digits = rawText.replace(/[^\d]/g, '');

        return parseInt(digits, 10) || 0;
    }


    // ============================================================
    // Rozpoznawanie tabel Steam
    // ============================================================

    function getHeaders(table) {
        return Array.from(
            table.querySelectorAll('thead th')
        ).map(th => normalizeText(th.textContent));
    }


    function isSteamMarketOrderTable(table) {
        const headers = getHeaders(table);

        if (headers.length < 2) {
            return false;
        }

        const firstHeader = headers[0];
        const lastHeader = headers[headers.length - 1];

        const priceHeader =
            firstHeader === 'cena' ||
            firstHeader === 'price';

        const quantityHeader =
            lastHeader === 'liczba' ||
            lastHeader === 'quantity';

        return priceHeader && quantityHeader;
    }


    function getMarketTables() {
        return Array.from(
            document.querySelectorAll('table')
        ).filter(isSteamMarketOrderTable);
    }


    // ============================================================
    // Summary row
    // ============================================================

    function createSummaryRow(
        columnCount,
        groupIndex
    ) {
        const summaryRow = document.createElement('tr');

        summaryRow.className = SUMMARY_CLASS;
        summaryRow.dataset.szarikGroup = String(groupIndex);

        const descriptionCell = document.createElement('td');

        descriptionCell.colSpan = Math.max(
            1,
            columnCount - 1
        );

        const valueCell = document.createElement('td');

        summaryRow.appendChild(descriptionCell);
        summaryRow.appendChild(valueCell);

        return summaryRow;
    }


    function updateSummaryRow(
        summaryRow,
        rangeStart,
        rangeEnd,
        sectionSum,
        totalSum
    ) {
        const descriptionCell =
            summaryRow.cells[0];

        const valueCell =
            summaryRow.cells[
                summaryRow.cells.length - 1
            ];

        const description =
            `Section summary [${rangeStart}-${rangeEnd}]:`;

        const value =
            `${sectionSum} ` +
            `<span class="szarik-total">(Total: ${totalSum})</span>`;


        if (
            descriptionCell.textContent !==
            description
        ) {
            descriptionCell.textContent =
                description;
        }


        if (
            valueCell.innerHTML !==
            value
        ) {
            valueCell.innerHTML =
                value;
        }
    }


    // ============================================================
    // Przetwarzanie tabeli
    // ============================================================

    function processTable(table) {
        const tbody = table.querySelector('tbody');

        if (!tbody) {
            return;
        }


        // --------------------------------------------------------
        // Pobieramy prawdziwe wiersze Steam.
        // Summary-row NIE są wliczane.
        // --------------------------------------------------------

        const dataRows = Array.from(
            tbody.children
        ).filter(row =>
            row.tagName === 'TR' &&
            !row.classList.contains(SUMMARY_CLASS) &&
            row.querySelector('td')
        );


        if (!dataRows.length) {
            return;
        }


        // --------------------------------------------------------
        // Zbieramy już istniejące summary.
        //
        // Nie usuwamy ich za każdym razem!
        // Dzięki temu nie ma migania.
        // --------------------------------------------------------

        const existingSummaries =
            new Map();

        tbody.querySelectorAll(
            `tr.${SUMMARY_CLASS}`
        ).forEach(row => {
            const groupIndex =
                Number(row.dataset.szarikGroup);

            if (
                Number.isFinite(groupIndex)
            ) {
                existingSummaries.set(
                    groupIndex,
                    row
                );
            }
        });


        let totalSum = 0;
        let sectionSum = 0;
        let counter = 0;
        let groupIndex = 0;


        dataRows.forEach((row, index) => {
            const cells =
                Array.from(row.cells);

            if (!cells.length) {
                return;
            }

            const countCell =
                cells[cells.length - 1];

            const count =
                parseCount(
                    countCell.textContent
                );


            // ----------------------------------------------------
            // Podświetlenie dużych paczek
            // ----------------------------------------------------

            countCell.classList.toggle(
                LARGE_STACK_CLASS,
                count >= LARGE_STACK_LIMIT
            );


            // ----------------------------------------------------
            // Sumowanie
            // ----------------------------------------------------

            totalSum += count;
            sectionSum += count;
            counter++;


            // ----------------------------------------------------
            // Summary co 10 wierszy
            // ----------------------------------------------------

            if (
                counter ===
                ROWS_PER_SECTION
            ) {
                const rangeEnd =
                    index + 1;

                const rangeStart =
                    rangeEnd -
                    ROWS_PER_SECTION +
                    1;


                let summaryRow =
                    existingSummaries.get(
                        groupIndex
                    );


                // -----------------------------------------------
                // Jeśli Steam przebudował DOM i summary zniknęło,
                // tworzymy je od nowa.
                // -----------------------------------------------

                if (!summaryRow) {
                    summaryRow =
                        createSummaryRow(
                            cells.length,
                            groupIndex
                        );
                }


                // -----------------------------------------------
                // Aktualizujemy TYLKO tekst/liczby.
                // -----------------------------------------------

                updateSummaryRow(
                    summaryRow,
                    rangeStart,
                    rangeEnd,
                    sectionSum,
                    totalSum
                );


                // -----------------------------------------------
                // Pilnujemy pozycji bez usuwania/re-renderowania.
                // -----------------------------------------------

                if (
                    row.nextElementSibling !==
                    summaryRow
                ) {
                    row.insertAdjacentElement(
                        'afterend',
                        summaryRow
                    );
                }


                existingSummaries.delete(
                    groupIndex
                );

                groupIndex++;

                sectionSum = 0;
                counter = 0;
            }
        });


        // --------------------------------------------------------
        // Jeżeli wcześniej było więcej grup niż teraz,
        // usuwamy tylko nadmiarowe summary.
        // --------------------------------------------------------

        for (
            const summaryRow
            of existingSummaries.values()
        ) {
            summaryRow.remove();
        }
    }


    // ============================================================
    // Główne przeliczenie
    // ============================================================

    function calculateSummaries() {
        /*
         * Podczas naszych zmian DOM odłączamy observer,
         * żeby skrypt nie reagował sam na siebie.
         */
        if (observer) {
            observer.disconnect();
        }

        try {
            const tables =
                getMarketTables();

            tables.forEach(
                processTable
            );
        } finally {
            startObserver();
        }
    }


    // ============================================================
    // Scheduler
    // ============================================================

    /*
     * NIE MA już setTimeout(..., 100).
     *
     * queueMicrotask wykona przeliczenie praktycznie natychmiast
     * po aktualizacji DOM przez Steam, przed następnym paintem.
     *
     * Jeżeli Steam wykona kilka mutacji naraz,
     * robimy tylko jedno przeliczenie.
     */
    function scheduleCalculation() {
        if (calculationQueued) {
            return;
        }

        calculationQueued = true;

        queueMicrotask(() => {
            calculationQueued = false;

            calculateSummaries();
        });
    }


    // ============================================================
    // Observer
    // ============================================================

    function startObserver() {
        if (!document.body) {
            return;
        }

        if (!observer) {
            observer =
                new MutationObserver(() => {
                    scheduleCalculation();
                });
        }

        observer.observe(
            document.body,
            {
                childList: true,
                subtree: true,
                characterData: true
            }
        );
    }


    // ============================================================
    // Init
    // ============================================================

    function init() {
        injectStyles();

        /*
         * Najpierw observer, bo Steam może jeszcze dynamicznie
         * ładować / przebudowywać orderbook.
         */
        startObserver();

        /*
         * Pierwsze przeliczenie.
         */
        calculateSummaries();
    }


    init();

})();
