define(['../accUtils', 'knockout', 'ojs/ojarraydataprovider', 'ojs/ojpagingdataproviderview', 'ojL10n!resources/nls/translations', 'ojs/ojconfig', 'ojs/ojtable', 'ojs/ojpagingcontrol', 'ojs/ojinputtext', 'ojs/ojselectsingle', 'ojs/ojdialog'],
  function (accUtils, ko, ArrayDataProvider, PagingDataProviderView, translations, Config) {
    const DATA_INDEX_URL = 'json/index.json';
    const FILTER_DELAY_MS = 500;
    const PAGE_SIZE = 100;
    const PDF_NAME_END_LENGTH = 23;
    const pagedProvider = rows => new PagingDataProviderView(new ArrayDataProvider(rows, { keyAttributes: 'rowNumber' }));

    function NotificariViewModel() {
      this.translations = translations;
      this.error = ko.observable('');
      this.loading = ko.observable(true);
      this.layoutReady = ko.observable(false);
      this.datasets = ko.observable(new ArrayDataProvider([], { keyAttributes: 'json' }));
      this.selectedDataset = ko.observable(null);
      const datasetEntries = ko.observable([]);
      this.selectedPdfUrl = ko.pureComputed(() => {
        const entry = datasetEntries().find(item => item.json === this.selectedDataset());
        return entry ? entry.pdf : null;
      });
      this.selectedPdfName = ko.pureComputed(() => {
        const url = this.selectedPdfUrl();
        return url ? decodeURIComponent(new URL(url, document.baseURI).pathname.split('/').pop()) : '';
      });
      this.pdfNameStart = ko.pureComputed(() => Array.from(this.selectedPdfName()).slice(0, -PDF_NAME_END_LENGTH).join(''));
      this.pdfNameEnd = ko.pureComputed(() => Array.from(this.selectedPdfName()).slice(-PDF_NAME_END_LENGTH).join(''));
      this.pageSize = ko.observable(PAGE_SIZE);
      this.dataProvider = ko.observable(pagedProvider([]));
      // Same texts as the defaults, minus the trailing "items" word
      this.pagingTranslations = {
        fullMsgItemRange: '{pageFrom}-{pageTo} ' + translations.of + ' {pageMax}',
        fullMsgItem: '{pageTo} ' + translations.of + ' {pageMax}'
      };

      // The paging control prints raw numbers, so add thousands separators for the current locale
      const numberFormat = new Intl.NumberFormat(Config.getLocale());
      let formatPending = false;
      const formatNumbers = () => {
        formatPending = false;
        document.querySelectorAll('#notificari-root .oj-pagingcontrol-nav-input-summary, #notificari-root .oj-pagingcontrol-nav-input-max')
          .forEach(el => {
            const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
            for (let node = walker.nextNode(); node; node = walker.nextNode()) {
              const text = node.nodeValue.replace(/\d{4,}/g, n => numberFormat.format(Number(n)));
              if (text !== node.nodeValue) {
                node.nodeValue = text;
              }
            }
          });
      };
      const observer = new MutationObserver(() => {
        if (!formatPending) {
          formatPending = true;
          requestAnimationFrame(formatNumbers);
        }
      });
      this.tableHeight = ko.observable('60vh');
      this.loadingRows = Array.from({ length: 60 }, (_, i) => i);

      const fields = ['name', 'dci', 'pharmaceuticalForm', 'packageSize', 'lot', 'notifiedQuantity', 'notificationDate'];
      const columnWidths = {
        name: '24rem',
        dci: '24rem',
        pharmaceuticalForm: '18rem',
        packageSize: '24rem',
        lot: '10rem',
        notifiedQuantity: '11.5rem',
        notificationDate: '10rem'
      };
      const alignment = { notifiedQuantity: 'oj-helper-text-align-end', notificationDate: 'oj-helper-text-align-center' };
      // rowNumber is the position of the row in the PDF/JSON, so it stays stable when filtering
      this.columns = [{ headerText: '#', field: 'rowNumber', resizable: 'enabled', sortable: 'disabled', width: '5rem',
          className: 'oj-helper-text-align-center', headerClassName: 'oj-helper-text-align-center' }]
        .concat(fields.map(field => ({
          headerText: translations[field], field, width: columnWidths[field], minWidth: columnWidths[field],
          resizable: 'enabled', sortable: 'disabled', template: 'cellTemplate', className: alignment[field]
        })));

      this.filters = fields.map(field => ({ field, label: translations[field], value: ko.observable('') }));

      this.entryTitle = ko.observable('');
      this.entryFields = ko.observableArray([]);
      this.skipAnimation = event => {
        event.preventDefault();
        event.detail.endCallback();
      };
      this.closeEntry = () => document.getElementById('entry-dialog').close();

      // Texts of the filters currently applied, so matches are bolded in the visible cells
      const appliedFilters = {};
      const escapeRegExp = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      this.highlightParts = (columnIndex, value) => {
        const text = String(value ?? '');
        const needle = appliedFilters[fields[columnIndex - 1]];
        if (!needle) {
          return [{ text, match: false }];
        }
        const parts = [];
        let last = 0;
        for (const m of text.matchAll(new RegExp(escapeRegExp(needle), 'gi'))) {
          if (m.index > last) {
            parts.push({ text: text.slice(last, m.index), match: false });
          }
          parts.push({ text: m[0], match: true });
          last = m.index + m[0].length;
        }
        if (last < text.length || parts.length === 0) {
          parts.push({ text: text.slice(last), match: false });
        }
        return parts;
      };

      let allRows = [];
      let timer;
      // Replacing the data resets the table's horizontal scroll, which hides the filter being typed in
      const getScroller = () => document.querySelector('#notificari-table .oj-table-scroller');
      const keepHorizontalScroll = left => {
        let attempts = 0;
        const restore = () => {
          const scroller = getScroller();
          if (scroller && scroller.scrollLeft === 0) {
            scroller.scrollLeft = left;
          } else if (++attempts < 20) {
            setTimeout(restore, 50);
          }
        };
        setTimeout(restore, 0);
      };
      const applyFilters = () => {
        const active = this.filters
          .map(f => ({ field: f.field, text: f.value().trim().toLowerCase() }))
          .filter(f => f.text);
        this.filters.forEach(f => { appliedFilters[f.field] = f.value().trim(); });
        const rows = active.length === 0
          ? allRows
          : allRows.filter(row => active.every(f => String(row[f.field] ?? '').toLowerCase().includes(f.text)));
        const scroller = getScroller();
        const left = scroller ? scroller.scrollLeft : 0;
        this.dataProvider(pagedProvider(rows));
        if (left > 0) {
          keepHorizontalScroll(left);
        }
      };
      this.filters.forEach(f => f.value.subscribe(() => {
        clearTimeout(timer);
        timer = setTimeout(applyFilters, FILTER_DELAY_MS);
      }));

      let datasetRequest;
      const readJson = async (url, signal) => {
        const response = await fetch(url, { signal });
        if (!response.ok) {
          throw new Error('HTTP ' + response.status + ' for ' + url);
        }
        return response.json();
      };
      const loadDataset = async file => {
        if (datasetRequest) {
          datasetRequest.abort();
        }
        const request = new AbortController();
        datasetRequest = request;
        this.error('');
        this.loading(true);
        allRows = [];
        this.dataProvider(pagedProvider([]));
        try {
          const data = await readJson('json/' + encodeURIComponent(file), request.signal);
          if (request.signal.aborted) {
            return;
          }
          // Each row is an array of values in the same order as `fields`.
          allRows = data.map((values, i) => {
            const row = { rowNumber: i + 1 };
            fields.forEach((field, j) => { row[field] = values[j]; });
            return row;
          });
          applyFilters();
        } catch (e) {
          if (!request.signal.aborted) {
            console.error(e);
            this.error(translations.loadingError);
          }
        } finally {
          if (!request.signal.aborted) {
            this.loading(false);
            setTimeout(fitTable, 0);
          }
        }
      };
      this.selectedDataset.subscribe(file => {
        if (file) {
          loadDataset(file);
        }
      });
      readJson(DATA_INDEX_URL)
        .then(datasets => {
          if (!Array.isArray(datasets) || datasets.length === 0) {
            throw new Error('No data files listed in ' + DATA_INDEX_URL);
          }
          datasetEntries(datasets);
          this.datasets(new ArrayDataProvider(datasets, { keyAttributes: 'json' }));
          this.selectedDataset(datasets[0].json);
        })
        .catch(e => {
          console.error(e);
          this.error(translations.loadingError);
          this.loading(false);
        });

      // Size the table so its bottom edge sits just above the footer, avoiding a second (page) scrollbar
      const fitTable = () => {
        const table = document.getElementById('notificari-table');
        if (!table) {
          return;
        }
        const footer = document.querySelector('footer');
        const footerHeight = footer ? footer.offsetHeight : 0;
        const top = table.getBoundingClientRect().top + window.scrollY;
        this.tableHeight(Math.max(200, window.innerHeight - top - footerHeight - 16) + 'px');
        // Measure what is left over after layout (margins, borders) and trim it
        requestAnimationFrame(() => {
          const overflow = document.documentElement.scrollHeight - window.innerHeight;
          if (overflow > 0) {
            this.tableHeight(Math.max(200, table.offsetHeight - overflow) + 'px');
          }
          requestAnimationFrame(() => fitPageSize(0));
        });
      };

      // Show as many rows per page as fit in the table body, so the table itself never scrolls
      const fitPageSize = attempt => {
        if (this.loading()) {
          return;
        }
        const table = document.getElementById('notificari-table');
        const header = table && table.querySelector('.oj-table-header');
        const row = table && table.querySelector('.oj-table-body-row');
        if (!row || !header) {
          if (table && attempt < 20) {
            setTimeout(() => fitPageSize(attempt + 1), 100);
          }
          return;
        }
        // The scroller's clientHeight excludes the horizontal scrollbar, which the table's own height includes
        const scroller = table.querySelector('.oj-table-scroller') || table;
        const available = scroller.clientHeight - header.offsetHeight - 4;
        const rows = Math.max(1, Math.floor(available / row.getBoundingClientRect().height));
        if (rows !== this.pageSize()) {
          this.pageSize(rows);
        }
        setTimeout(() => verifyFit(0), 200);
      };

      // Layout estimates can be off by a row or a few pixels, so check the real overflow and correct it
      const verifyFit = attempt => {
        if (this.loading()) {
          return;
        }
        const table = document.getElementById('notificari-table');
        const scroller = table && table.querySelector('.oj-table-scroller');
        if (!scroller || attempt >= 8) {
          return;
        }
        const pageOverflow = document.documentElement.scrollHeight - window.innerHeight;
        if (pageOverflow > 0) {
          this.tableHeight(Math.max(200, table.offsetHeight - pageOverflow) + 'px');
        } else if (scroller.scrollHeight - scroller.clientHeight > 1 && this.pageSize() > 1) {
          const row = scroller.querySelector('.oj-table-body-row');
          const rowHeight = row ? row.getBoundingClientRect().height : 48;
          const excessRows = Math.ceil((scroller.scrollHeight - scroller.clientHeight) / rowHeight);
          this.pageSize(Math.max(1, this.pageSize() - excessRows));
        } else {
          return;
        }
        setTimeout(() => verifyFit(attempt + 1), 200);
      };
      // Focusing a filter input only scrolls the input into view, so bring the whole column into view instead
      const showFocusedColumn = event => {
        const cell = event.target.closest('.oj-table-column-header-cell');
        const scroller = document.querySelector('#notificari-table .oj-table-scroller');
        if (!cell || !scroller) {
          return;
        }
        requestAnimationFrame(() => {
          const cellBox = cell.getBoundingClientRect();
          const scrollerBox = scroller.getBoundingClientRect();
          let delta = 0;
          if (cellBox.right > scrollerBox.left + scroller.clientWidth) {
            delta = cellBox.right - (scrollerBox.left + scroller.clientWidth);
          }
          if (cellBox.left - delta < scrollerBox.left) {
            delta = cellBox.left - scrollerBox.left;
          }
          if (delta !== 0) {
            scroller.scrollBy({ left: delta, behavior: 'smooth' });
          }
        });
      };
      // Clicking a row shows the whole entry, one field per line
      const showEntry = event => {
        const row = event.target.closest('.oj-table-body-row');
        if (!row || window.getSelection().toString()) {
          return;
        }
        const rowNumber = Number(row.querySelector('.oj-table-data-cell').textContent.trim());
        const data = allRows[rowNumber - 1];
        if (!data) {
          return;
        }
        this.entryTitle(translations.entryDetails + ' #' + rowNumber);
        this.entryFields(fields.map(field => ({ label: translations[field], value: String(data[field] ?? '') })));
        document.getElementById('entry-dialog').open();
      };
      this.connected = () => {
        accUtils.announce(translations.notificationsLoaded);
        document.title = translations.notifications;
        window.addEventListener('resize', fitTable);
        document.getElementById('notificari-table').addEventListener('focusin', showFocusedColumn);
        document.getElementById('notificari-table').addEventListener('click', showEntry);
        observer.observe(document.getElementById('notificari-root'), { childList: true, subtree: true, characterData: true });
        setTimeout(() => {
          fitTable();
          requestAnimationFrame(() => this.layoutReady(true));
        }, 0);
      };
      this.disconnected = () => {
        window.removeEventListener('resize', fitTable);
        const table = document.getElementById('notificari-table');
        if (table) {
          table.removeEventListener('focusin', showFocusedColumn);
          table.removeEventListener('click', showEntry);
        }
        observer.disconnect();
      };
    }

    return NotificariViewModel;
  }
);
