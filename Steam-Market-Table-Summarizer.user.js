// ==UserScript==
// @name        Steam Market Table Summarizer
// @namespace   Violentmonkey Scripts
// @match       https://steamcommunity.com/market/listings/*
// @grant       none
// @version     1.0
// @author      Cmdr Szarik
// @description Podsumowanie liczby elementów w tabeli co 10 wierszy. [16.01.2026, 17:16:52]
// ==/UserScript==
(function() {
    'use strict';

    function calculateSummaries() {
        const table = document.querySelector('#market_commodity_forsale_table table, #market_home_listing_table');
        if (!table) return;

        const rows = Array.from(table.querySelectorAll('tr:not(.summary-row)'));
        const dataRows = rows.filter(row => row.querySelector('td') && !row.querySelector('th'));

        let totalSum = 0;
        let sectionSum = 0;
        let counter = 0;

        // Usuwamy stare podsumowania
        table.querySelectorAll('.summary-row').forEach(row => row.remove());

        dataRows.forEach((row, index) => {
            const countCell = row.cells[row.cells.length - 1];
            if (!countCell) return;



            //const count = parseInt(countCell.textContent.replace(/[^\d]/g, '')) || 0;
          let count = 0;
            const rawText = countCell.textContent.trim();

          // FIX: Obsługa formatu "X / Y" (Twoje wystawione przedmioty)
            if (rawText.includes('/')) {
                // Splitujemy po ukośniku i bierzemy prawą stronę (całkowitą ilość)
                const parts = rawText.split('/');
                count = parseInt(parts[parts.length - 1].replace(/[^\d]/g, '')) || 0;
            } else {
                // Standardowe zliczanie dla zwykłych wierszy
                count = parseInt(rawText.replace(/[^\d]/g, '')) || 0;
            }


            // Wizualne wyróżnienie dużych paczek (>= 10)
            if (count >= 10) {
                // bezpośrednio kolor tła
              countCell.style.backgroundColor = '#2a475e';
              // i np. kolor tekstu
              countCell.style.color = '#85ef06';
            }

            totalSum += count;
            sectionSum += count;
            counter++;

            // Co 10 wierszy danych
            if (counter === 10) {
                const summaryRow = document.createElement('tr');
                summaryRow.className = 'summary-row';
                /*summaryRow.style.backgroundColor = '#2a475e';
                summaryRow.style.color = '#85ef06';
                summaryRow.style.fontWeight = 'bold';*/
                summaryRow.style.backgroundColor = '#303030';
                summaryRow.style.color = '#85ef06'; // Jasnozielony dla czytelności
                summaryRow.style.fontWeight = 'bold';
                summaryRow.style.textAlign = 'right';

                const colCount = row.cells.length;

                // Obliczanie zakresu: index jest 0-based, więc dodajemy 1
                const rangeStart = (index + 1) - 9;
                const rangeEnd = index + 1;

              // padding: 5px; border-top: 1px solid #555;
              // padding: 5px 10px; text-align: right; border-top: 1px solid #444;
              // padding: 5px; text-align: right; border-top: 1px solid #444
                summaryRow.innerHTML = `
                    <td colspan="${colCount - 1}" style="padding: 5px; border-top: 1px solid #555;">
                        Section summary [${rangeStart}-${rangeEnd}]:
                    </td>
                    <td style="padding: 5px; border-top: 1px solid #555;">
                        ${sectionSum}  <span style="color: #aaa; font-weight: normal;">(Total: ${totalSum})</span>
                    </td>
                `; /* Suma całego arkusza [1-${rangeEnd}]:*/

                row.parentNode.insertBefore(summaryRow, row.nextSibling);

                sectionSum = 0;
                counter = 0;
            }
        });
    }

  function initObserver() {
    const tableContainer = document.querySelector('#market_commodity_forsale_table, #market_home_listing_table');
    if (!tableContainer) return;

    let summaryTimeout = null;


    // minimalny debounce, np. 50 ms, jeśli Steam w jednym „ticku” robi kilka mutacji i nie chcesz liczyć 5 razy pod rząd:
    const observer = new MutationObserver((mutations) => {
      /*
       // sprawdzamy, czy zmieniły się wiersze tabeli
       if (mutations.some(m => m.addedNodes.length || m.removedNodes.length)) {
        clearTimeout(summaryTimeout);
        summaryTimeout = setTimeout(calculateSummaries, 50);
      }*/
        // cokolwiek się wydarzyło w childList/subtree -> przelicz
        clearTimeout(summaryTimeout);
        summaryTimeout = setTimeout(calculateSummaries, 50); // mały debounce
    });

    observer.observe(tableContainer, {
      childList: true,
      subtree: true
    });
  }

  // pierwsze uruchomienie
  calculateSummaries();
  initObserver();



    // Obserwator zmian (Steam przeładowuje tabele przy zmianie stron)
    /*const observer = new MutationObserver((mutations) => {
        clearTimeout(window.summaryTimeout);
        window.summaryTimeout = setTimeout(calculateSummaries, 500);
    });

    observer.observe(document.body, { childList: true, subtree: true });

    // Pierwsze uruchomienie po załadowaniu
    setTimeout(calculateSummaries, 1000);*/


})();


/*
 *
 * (function() {
    'use strict';

    function calculateSummaries() {
        // Znajdź tabelę w kontenerze, o którym wspomniałeś
        const table = document.querySelector('#market_commodity_forsale_table table');
        if (!table) return;

        const rows = Array.from(table.querySelectorAll('tbody tr:not(.summary-row)'));
        // Pomijamy nagłówek (pierwszy wiersz z <th>)
        const dataRows = rows.filter(row => row.querySelector('td'));

        let totalSum = 0;
        let sectionSum = 0;
        let counter = 0;

        // Usuwamy stare podsumowania przed ponownym przeliczeniem
        table.querySelectorAll('.summary-row').forEach(row => row.remove());

        dataRows.forEach((row, index) => {
            // Pobieramy wartość z ostatniej komórki (Liczba)
            const countCell = row.cells[row.cells.length - 1];
            const count = parseInt(countCell.textContent.replace(/\s+/g, '')) || 0;

            totalSum += count;
            sectionSum += count;
            counter++;

            // Co 10 wierszy danych wstawiamy podsumowanie
            if (counter === 10) {
                const summaryRow = document.createElement('tr');
                summaryRow.className = 'summary-row';
                summaryRow.style.backgroundColor = '#303030';
                summaryRow.style.color = '#85ef06'; // Jasnozielony dla czytelności
                summaryRow.style.fontWeight = 'bold';
                summaryRow.style.textAlign = 'right';

                summaryRow.innerHTML = `
                    <td colspan="3" style="padding: 5px; border-top: 1px solid #555;">
                        Podsumowanie sekcji:
                    </td>
                    <td style="padding: 5px; border-top: 1px solid #555;">
                        ${sectionSum} <span style="color: #aaa; font-weight: normal;">(Total: ${totalSum})</span>
                    </td>
                `;

                row.parentNode.insertBefore(summaryRow, row.nextSibling);

                // Reset licznika sekcji
                sectionSum = 0;
                counter = 0;
            }
        });
    }

    // Ponieważ Steam ładuje te tabelki dynamicznie przez AJAX,
    // musimy obserwować zmiany w DOM lub odpalać skrypt cyklicznie
    const observer = new MutationObserver(() => {
        // Debouncing, aby nie przeciążać przeglądarki przy częstych zmianach
        clearTimeout(window.summaryTimeout);
        window.summaryTimeout = setTimeout(calculateSummaries, 500);
    });

    const target = document.querySelector('#market_commodity_forsale_table');
    if (target) {
        observer.observe(target, { childList: true, subtree: true });
    }

    // Pierwsze wywołanie
    setTimeout(calculateSummaries, 1000);
})();
*/
