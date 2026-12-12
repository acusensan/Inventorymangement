/* Inventory Management App - bundled application code */

/* ===== script.js ===== */
(() => {
    'use strict';
    const KEY = 'inventory.master.v1',
        BACKUPS = 'inventory.backups.v1',
        SETTINGS = 'inventory.settings.v1',
        PRECISION_FIX = 'inventory.precision.fix.v2';
    let db, filtered = [],
        page = 1,
        pageSize = Number.MAX_SAFE_INTEGER,
        editIndex = null,
        activeRow = null,
        sortState = {
            column: null,
            direction: 'asc'
        },
        saveTimer;
    const $ = s => document.querySelector(s),
        isCost = h => /^(costo|cost)$/i.test(String(h).trim()),
        isDaily = h => /^daily$/i.test(String(h).trim()),
        num = v => {
            const n = Number(String(v ?? '').replace(/[$,]/g, ''));
            return Number.isFinite(n) ? n : null
        },
        displayValue = (h, v) => {
            const n = num(v);
            if (n === null) return String(v ?? '');
            if (isCost(h)) {
                const raw = String(v ?? '').replace(/[$,]/g, '').trim();
                const decimals = (raw.split('.')[1] || '').length;
                return new Intl.NumberFormat(undefined, {
                    style: 'currency',
                    currency: 'USD',
                    minimumFractionDigits: decimals,
                    maximumFractionDigits: decimals
                }).format(n)
            }
            if (isDaily(h)) return n.toFixed(2);
            return String(v ?? '')
        },
        normalizedValue = (h, v) => {
            const raw = String(v ?? '').trim();
            const n = num(raw);
            return (n !== null && (isCost(h) || isDaily(h))) ? String(n) : raw
        },
        cleanImportedNumbers = () => {
            let changed = false;
            db.records.forEach(r => db.headers.forEach(h => {
                if ((isCost(h) || isDaily(h)) && typeof r[h] === 'string' && /^-?\d+\.\d{10,}$/.test(r[h])) {
                    const cleaned = String(Number(r[h]));
                    if (cleaned !== r[h]) {
                        r[h] = cleaned;
                        changed = true
                    }
                }
            }));
            if (changed) {
                db.updatedAt = new Date().toISOString();
                localStorage.setItem(KEY, JSON.stringify(db))
            }
        },
        esc = s => String(s ?? '').replace(/[&<>"']/g, m => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#39;'
        } [m]));

    function load() {
        try {
            db = JSON.parse(localStorage.getItem(KEY))
        } catch {}
        if (!db?.headers?.length) {
            db = structuredClone(window.INVENTORY_SEED);
            persist('Initial import');
        }
        db.records = db.records || [];
        db.updatedAt = db.updatedAt || new Date().toISOString();
        restoreSourcePrecision();
        cleanImportedNumbers();
        applySettings();
        render();
    }

    function restoreSourcePrecision() {
        if (localStorage.getItem(PRECISION_FIX) === 'done') return;
        const seed = window.INVENTORY_SEED;
        if (!seed?.records?.length) return;
        const partHeader = db.headers.find(h => /numero.*parte|part.*number/i.test(h)) || db.headers[0];
        const costHeader = db.headers.find(h => /^(costo|cost)$/i.test(h));
        const dailyHeader = db.headers.find(h => /^daily$/i.test(h));
        const seedPart = seed.headers.find(h => /numero.*parte|part.*number/i.test(h)) || seed.headers[0];
        const seedCost = seed.headers.find(h => /^(costo|cost)$/i.test(h));
        const seedDaily = seed.headers.find(h => /^daily$/i.test(h));
        const byPart = new Map(seed.records.map(r => [String(r[seedPart] ?? '').trim(), r]));
        let fixed = 0;
        db.records.forEach(r => {
            const src = byPart.get(String(r[partHeader] ?? '').trim());
            if (!src) return;
            if (costHeader && seedCost && src[seedCost] !== undefined && r[costHeader] !== src[seedCost]) {
                r[costHeader] = String(src[seedCost]);
                fixed++
            }
            if (dailyHeader && seedDaily && src[seedDaily] !== undefined && r[dailyHeader] !== src[seedDaily]) {
                r[dailyHeader] = String(src[seedDaily]);
                fixed++
            }
        });
        if (fixed) {
            db.updatedAt = new Date().toISOString();
            localStorage.setItem(KEY, JSON.stringify(db))
        }
        localStorage.setItem(PRECISION_FIX, 'done')
    }

    function persist(reason = 'Data changed') {
        db.updatedAt = new Date().toISOString();
        localStorage.setItem(KEY, JSON.stringify(db));
        window.dispatchEvent(new CustomEvent('inventory-db-updated'));
        clearTimeout(saveTimer);
        saveTimer = setTimeout(() => snapshot(reason), 700);
        status();
    }

    function snapshot(reason) {
        let b = [];
        try {
            b = JSON.parse(localStorage.getItem(BACKUPS)) || []
        } catch {}
        const signature = JSON.stringify(db);
        if (b[0]?.signature === signature) return;
        b.unshift({
            at: new Date().toISOString(),
            reason,
            signature,
            data: db
        });
        b = b.slice(0, 10);
        try {
            localStorage.setItem(BACKUPS, JSON.stringify(b))
        } catch {
            b = b.slice(0, 3);
            localStorage.setItem(BACKUPS, JSON.stringify(b))
        }
        stats();
    }

    function status() {
        $('#status').textContent = `Guardado • ${db.records.length} registros • ${new Date(db.updatedAt).toLocaleString()}`
    }

    function stats() {
        const unique = h => new Set(db.records.map(r => r[h]).filter(Boolean)).size;
        $('#itemCount').textContent = db.records.length;
        $('#programCount').textContent = unique(db.headers.find(h => /programa|program/i.test(h)));
        $('#locationCount').textContent = unique(db.headers.find(h => /localiz|location/i.test(h)));
        let b = [];
        try {
            b = JSON.parse(localStorage.getItem(BACKUPS)) || []
        } catch {}
        $('#backupCount').textContent = b.length;
    }

    function render() {
        const q = $('#searchInput').value.trim().toLowerCase();
        filtered = db.records.map((r, i) => ({
            r,
            i
        })).filter(x => !q || db.headers.some(h => String(x.r[h] ?? '').toLowerCase().includes(q)));
        if (sortState.column) {
            const h = sortState.column,
                dir = sortState.direction === 'asc' ? 1 : -1;
            filtered.sort((a, b) => {
                const av = String(a.r[h] ?? '').trim(),
                    bv = String(b.r[h] ?? '').trim(),
                    an = Number(av.replace(/[$,]/g, '')),
                    bn = Number(bv.replace(/[$,]/g, ''));
                if (av !== '' && bv !== '' && Number.isFinite(an) && Number.isFinite(bn)) return (an - bn) * dir;
                return av.localeCompare(bv, undefined, {
                    numeric: true,
                    sensitivity: 'base'
                }) * dir
            })
        }
        const pages = 1;
        page = 1;
        const start = 0,
            shown = filtered;
        $('#tableHead').innerHTML = '<tr>' + db.headers.map(h => `<th><button type="button" class="sort-btn${sortState.column===h?' active':''}" data-sort="${esc(h)}" title="Sort by ${esc(h)}">${esc(h)}<span>${sortState.column===h?(sortState.direction==='asc'?'▲':'▼'):'↕'}</span></button></th>`).join('') + '<th class="actions">Actions</th></tr>';
        $('#tableBody').innerHTML = shown.map(({
            r,
            i
        }) => `<tr class="${activeRow===i?'editing':''}">` + db.headers.map(h => `<td contenteditable="${activeRow===i}" data-i="${i}" data-h="${esc(h)}" title="${esc(displayValue(h,r[h]))}">${esc(displayValue(h,r[h]))}</td>`).join('') + `<td class="actions"><button data-edit="${i}">${activeRow===i?'Done':'Edit'}</button> <button class="danger" data-delete="${i}">Delete</button></td></tr>`).join('') || `<tr><td colspan="${db.headers.length+1}">No records found.</td></tr>`;
        $('#pageInfo').textContent = `Showing all ${filtered.length} records`;
        status();
        stats();
    }

    function toast(msg) {
        const t = $('#toast');
        t.textContent = msg;
        t.classList.add('show');
        setTimeout(() => t.classList.remove('show'), 1800)
    }

    function openItem(i = null) {
        editIndex = i;
        $('#dialogTitle').textContent = i === null ? 'Add item' : 'Edit item';
        const rec = i === null ? {} : db.records[i];
        $('#formFields').innerHTML = db.headers.map((h, n) => `<label>${esc(h)}<input name="f${n}" value="${esc(rec[h]??'')}"></label>`).join('');
        $('#itemDialog').showModal();
    }

    function saveItem(e) {
        e.preventDefault();
        const inputs = [...$('#formFields').querySelectorAll('input')],
            rec = {};
        db.headers.forEach((h, i) => rec[h] = inputs[i].value.trim());
        if (editIndex === null) db.records.unshift(rec);
        else db.records[editIndex] = rec;
        persist(editIndex === null ? 'Item added' : 'Item edited');
        $('#itemDialog').close();
        page = 1;
        render();
        toast('Item saved');
    }

    function parseCSV(text) {
        const rows = [];
        let row = [],
            cell = '',
            quote = false;
        for (let i = 0; i < text.length; i++) {
            const c = text[i];
            if (c === '"') {
                if (quote && text[i + 1] === '"') {
                    cell += '"';
                    i++;
                } else quote = !quote;
            } else if (c === ',' && !quote) {
                row.push(cell);
                cell = '';
            } else if ((c === '\n' || c === '\r') && !quote) {
                if (c === '\r' && text[i + 1] === '\n') i++;
                row.push(cell);
                cell = '';
                if (row.some(v => v !== '')) rows.push(row);
                row = [];
            } else cell += c;
        }
        row.push(cell);
        if (row.some(v => v !== '')) rows.push(row);
        return rows;
    }

    function csvEscape(v) {
        v = String(v ?? '');
        return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v
    }

    function download(name, text, type) {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([text], {
            type
        }));
        a.download = name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000)
    }

    function backup() {
        snapshot('Manual backup');
        download(`inventory-backup-${new Date().toISOString().slice(0,10)}.json`, JSON.stringify({
            app: 'Inventory Database',
            version: 1,
            exportedAt: new Date().toISOString(),
            data: db
        }, null, 2), 'application/json');
        toast('Backup downloaded')
    }

    function manageColumns() {
        $('#columnList').innerHTML = db.headers.map((h, i) => `<div class="column-row"><input value="${esc(h)}" data-col="${i}"><button type="button" class="danger" data-remove-col="${i}">Remove</button></div>`).join('');
        $('#columnsDialog').showModal();
    }

    function renameColumn(i, name) {
        name = name.trim();
        const old = db.headers[i];
        if (!name || name === old || db.headers.includes(name)) return render();
        db.headers[i] = name;
        db.records.forEach(r => {
            r[name] = r[old] ?? '';
            delete r[old]
        });
        persist('Column renamed');
        render();
        manageColumns();
    }
    $('#searchInput').addEventListener('input', () => {
        page = 1;
        render()
    });
    $('#addBtn').onclick = () => openItem();
    $('#saveItemBtn').onclick = saveItem;
    $('#backupBtn').onclick = backup;
    $('#exportJsonBtn').onclick = backup;
    $('#exportCsvBtn').onclick = () => download('inventory-data.csv', '\ufeff' + [db.headers, ...db.records.map(r => db.headers.map(h => r[h] ?? ''))].map(r => r.map(csvEscape).join(',')).join('\r\n'), 'text/csv;charset=utf-8');
    $('#tableHead').addEventListener('click', e => {
        const btn = e.target.closest('[data-sort]');
        if (!btn) return;
        const column = btn.dataset.sort;
        if (sortState.column === column) sortState.direction = sortState.direction === 'asc' ? 'desc' : 'asc';
        else sortState = {
            column,
            direction: 'asc'
        };
        activeRow = null;
        render()
    });
    $('#tableBody').addEventListener('focus', e => {
        const td = e.target.closest('td[contenteditable]');
        if (!td) return;
        const i = +td.dataset.i,
            h = td.dataset.h;
        td.textContent = db.records[i][h] ?? ''
    }, true);
    $('#tableBody').addEventListener('blur', e => {
        const td = e.target.closest('td[contenteditable]');
        if (!td) return;
        const i = +td.dataset.i,
            h = td.dataset.h,
            v = normalizedValue(h, td.textContent);
        if (db.records[i][h] !== v) {
            db.records[i][h] = v;
            persist('Cell edited');
            toast('Saved')
        }
        td.textContent = displayValue(h, db.records[i][h]);
        td.title = td.textContent
    }, true);
    $('#tableBody').addEventListener('click', e => {
        const ed = e.target.dataset.edit,
            del = e.target.dataset.delete;
        if (ed !== undefined) {
            const i = +ed;
            activeRow = activeRow === i ? null : i;
            render();
            if (activeRow === i) {
                const cell = document.querySelector(`#tableBody td[data-i="${i}"]`);
                cell?.focus()
            } else toast('Changes saved')
        }
        if (del !== undefined && confirm('Delete this inventory item?')) {
            db.records.splice(+del, 1);
            persist('Item deleted');
            render();
            toast('Item deleted')
        }
    });
    $('#csvInput').onchange = async e => {
        const file = e.target.files[0];
        if (!file) return;
        const rows = parseCSV((await file.text()).replace(/^\ufeff/, ''));
        if (rows.length < 1) return toast('CSV is empty');
        const headers = rows[0].map(x => x.trim());
        const records = rows.slice(1).map(row => Object.fromEntries(headers.map((h, i) => [h, row[i] ?? ''])));
        if (confirm(`Replace the database with ${records.length} CSV records? A backup will be kept.`)) {
            snapshot('Before CSV import');
            db = {
                headers,
                records,
                updatedAt: new Date().toISOString()
            };
            persist('CSV imported');
            page = 1;
            render();
            toast('CSV imported')
        }
        e.target.value = ''
    };
    $('#jsonInput').onchange = async e => {
        try {
            const obj = JSON.parse(await e.target.files[0].text()),
                d = obj.data || obj;
            if (!d.headers?.length || !Array.isArray(d.records)) throw Error();
            snapshot('Before restore');
            db = d;
            persist('Backup restored');
            render();
            toast('Backup restored')
        } catch {
            toast('Invalid backup file')
        }
        e.target.value = ''
    };
    $('#columnsBtn').onclick = manageColumns;
    $('#columnList').addEventListener('change', e => {
        if (e.target.dataset.col !== undefined) renameColumn(+e.target.dataset.col, e.target.value)
    });
    $('#columnList').addEventListener('click', e => {
        if (e.target.dataset.removeCol !== undefined) {
            const i = +e.target.dataset.removeCol;
            if (db.headers.length <= 1) return toast('Keep at least one column');
            const h = db.headers[i];
            if (confirm(`Remove column “${h}” and its data?`)) {
                db.headers.splice(i, 1);
                db.records.forEach(r => delete r[h]);
                persist('Column removed');
                render();
                manageColumns()
            }
        }
    });
    $('#addColumnBtn').onclick = () => {
        const n = $('#newColumnName').value.trim();
        if (!n || db.headers.includes(n)) return toast('Use a unique column name');
        db.headers.push(n);
        db.records.forEach(r => r[n] = '');
        persist('Column added');
        $('#newColumnName').value = '';
        render();
        manageColumns()
    };

    function applySettings() {
        let settings = {};
        try {
            settings = JSON.parse(localStorage.getItem(SETTINGS)) || {}
        } catch {}
        const savedTheme = settings.theme === 'dark' ? 'oled' : settings.theme;
        const theme = ['light', 'oled'].includes(savedTheme) ? savedTheme : 'light';
        document.body.className = theme;
        const picker = $('#themeSelect');
        if (picker) picker.value = theme
    }
    const themeSelect = $('#themeSelect');
    if (themeSelect) themeSelect.onchange = () => {
        let settings = {};
        try {
            settings = JSON.parse(localStorage.getItem(SETTINGS)) || {}
        } catch {}
        settings.theme = themeSelect.value;
        document.body.className = settings.theme;
        localStorage.setItem(SETTINGS, JSON.stringify(settings))
    };
    window.InventoryDB = {
        get: () => structuredClone(db),
        save: d => {
            db = structuredClone(d);
            persist('Saved by another page');
            render()
        },
        key: KEY
    };
    window.addEventListener('storage', e => {
        if (e.key === KEY) {
            try {
                db = JSON.parse(e.newValue);
                render()
            } catch {}
        }
    });
    setInterval(() => snapshot('Scheduled local backup'), 5 * 60 * 1000);
    load();
})();


/* ===== secondary-databases.js ===== */
(() => {
    'use strict';
    const CONFIG = {
        hilos: {
            key: 'inventory.hilos.v1',
            label: 'Hilos'
        },
        piel: {
            key: 'inventory.piel.v1',
            label: 'Piel'
        }
    };
    const state = {},
        ui = {
            hilos: {
                sort: null,
                dir: 'asc',
                editing: null
            },
            piel: {
                sort: null,
                dir: 'asc',
                editing: null
            }
        };
    let dialogDb = null,
        dialogIndex = null,
        columnDb = null;
    const $ = s => document.querySelector(s),
        esc = s => String(s ?? '').replace(/[&<>"']/g, m => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#39;'
        } [m]));

    function parseCSV(text) {
        const rows = [];
        let row = [],
            cell = '',
            quote = false;
        for (let i = 0; i < text.length; i++) {
            const c = text[i];
            if (c === '"') {
                if (quote && text[i + 1] === '"') {
                    cell += '"';
                    i++
                } else quote = !quote
            } else if (c === ',' && !quote) {
                row.push(cell);
                cell = ''
            } else if ((c === '\n' || c === '\r') && !quote) {
                if (c === '\r' && text[i + 1] === '\n') i++;
                row.push(cell);
                cell = '';
                if (row.some(v => v !== '')) rows.push(row);
                row = []
            } else cell += c
        }
        row.push(cell);
        if (row.some(v => v !== '')) rows.push(row);
        return rows
    }

    function loadDb(name) {
        try {
            const saved = JSON.parse(localStorage.getItem(CONFIG[name].key));
            state[name] = saved?.headers?.length ? saved : structuredClone(window.SECONDARY_DATABASE_SEED[name])
        } catch {
            state[name] = structuredClone(window.SECONDARY_DATABASE_SEED[name])
        }
        state[name].updatedAt = state[name].updatedAt || new Date().toISOString();
        localStorage.setItem(CONFIG[name].key, JSON.stringify(state[name]))
    }

    function persist(name, notify = true) {
        state[name].updatedAt = new Date().toISOString();
        localStorage.setItem(CONFIG[name].key, JSON.stringify(state[name]));
        if (notify) window.dispatchEvent(new CustomEvent('inventory-db-updated'));
        render(name);
        summary()
    }

    function panel(name) {
        return document.querySelector(`[data-db="${name}"]`)
    }

    function sortedRows(name) {
        const el = panel(name),
            db = state[name],
            q = el.querySelector('.secondary-search').value.trim().toLowerCase(),
            u = ui[name];
        const rows = db.records.map((r, i) => ({
            r,
            i
        })).filter(x => !q || db.headers.some(h => String(x.r[h] ?? '').toLowerCase().includes(q)));
        if (u.sort) {
            const h = u.sort,
                d = u.dir === 'asc' ? 1 : -1;
            rows.sort((a, b) => {
                const av = String(a.r[h] ?? '').trim(),
                    bv = String(b.r[h] ?? '').trim(),
                    an = Number(av.replace(/[$,]/g, '')),
                    bn = Number(bv.replace(/[$,]/g, ''));
                if (av && bv && Number.isFinite(an) && Number.isFinite(bn)) return (an - bn) * d;
                return av.localeCompare(bv, undefined, {
                    numeric: true,
                    sensitivity: 'base'
                }) * d
            })
        }
        return rows
    }

    function render(name) {
        const el = panel(name),
            db = state[name],
            u = ui[name],
            rows = sortedRows(name);
        el.querySelector('.secondary-head').innerHTML = '<tr>' + db.headers.map(h => `<th><button type="button" class="sort-btn${u.sort===h?' active':''}" data-sec-sort="${esc(h)}">${esc(h)}<span>${u.sort===h?(u.dir==='asc'?'▲':'▼'):'↕'}</span></button></th>`).join('') + '<th class="row-actions">Actions</th></tr>';
        el.querySelector('.secondary-body').innerHTML = rows.map(({
            r,
            i
        }) => `<tr class="${u.editing===i?'editing':''}">` + db.headers.map(h => `<td contenteditable="${u.editing===i}" data-sec-i="${i}" data-sec-h="${esc(h)}">${esc(r[h])}</td>`).join('') + `<td class="row-actions"><button data-sec-edit="${i}">${u.editing===i?'Done':'Edit'}</button> <button class="danger" data-sec-delete="${i}">Delete</button></td></tr>`).join('') || `<tr><td colspan="${db.headers.length+1}">No records found.</td></tr>`;
        el.querySelector('.secondary-summary').textContent = `Showing all ${rows.length} records`
    }

    function summary() {
        if (!state.hilos || !state.piel) return;
        const main = window.InventoryDB?.getMain?.() || window.INVENTORY_SEED,
            total = main.records.length + state.hilos.records.length + state.piel.records.length;
        $('#combinedDatabaseSummary').textContent = `Combined: ${total} records • Main ${main.records.length} • Hilos ${state.hilos.records.length} • Piel ${state.piel.records.length}`
    }

    function openEditor(name, index = null) {
        dialogDb = name;
        dialogIndex = index;
        const db = state[name],
            rec = index === null ? {} : db.records[index];
        $('#secondaryDialogTitle').textContent = `${index===null?'Add':'Edit'} ${CONFIG[name].label} item`;
        $('#secondaryFormFields').innerHTML = db.headers.map((h, i) => `<label>${esc(h)}<input name="f${i}" value="${esc(rec[h]??'')}"></label>`).join('');
        $('#secondaryItemDialog').showModal()
    }

    function openColumns(name) {
        columnDb = name;
        $('#secondaryColumnsTitle').textContent = `Manage ${CONFIG[name].label} columns`;
        $('#secondaryColumnList').innerHTML = state[name].headers.map((h, i) => `<div class="column-row"><input value="${esc(h)}" data-sec-col="${i}"><button type="button" class="danger" data-sec-remove-col="${i}">Remove</button></div>`).join('');
        $('#secondaryNewColumn').value = '';
        $('#secondaryColumnsDialog').showModal()
    }

    function toCSV(db) {
        return '\ufeff' + [db.headers, ...db.records.map(r => db.headers.map(h => r[h] ?? ''))].map(row => row.map(v => {
            v = String(v);
            return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v
        }).join(',')).join('\r\n')
    }

    function download(name, text) {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([text], {
            type: 'text/csv;charset=utf-8'
        }));
        a.download = name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000)
    }
    Object.keys(CONFIG).forEach(name => {
        loadDb(name);
        const el = panel(name);
        render(name);
        el.querySelector('.secondary-search').oninput = () => render(name);
        el.querySelector('.secondary-add').onclick = () => openEditor(name);
        el.querySelector('.secondary-columns').onclick = () => openColumns(name);
        el.querySelector('.secondary-export').onclick = () => download(`${name}-database.csv`, toCSV(state[name]));
        el.querySelector('.secondary-clear').onclick = () => {
            if (confirm(`Clear all ${state[name].records.length} ${CONFIG[name].label} records?`)) {
                state[name].records = [];
                persist(name)
            }
        };
        el.querySelector('.secondary-import').onchange = async e => {
            const f = e.target.files[0];
            if (!f) return;
            const rows = parseCSV((await f.text()).replace(/^\ufeff/, '')),
                headers = rows[0]?.map(x => x.trim()) || [];
            if (!headers.length) return;
            state[name] = {
                headers,
                records: rows.slice(1).map(row => Object.fromEntries(headers.map((h, i) => [h, row[i] ?? ''])))
            };
            ui[name].editing = null;
            persist(name);
            e.target.value = ''
        };
        el.querySelector('.secondary-head').onclick = e => {
            const b = e.target.closest('[data-sec-sort]');
            if (!b) return;
            const h = b.dataset.secSort;
            if (ui[name].sort === h) ui[name].dir = ui[name].dir === 'asc' ? 'desc' : 'asc';
            else {
                ui[name].sort = h;
                ui[name].dir = 'asc'
            }
            ui[name].editing = null;
            render(name)
        };
        el.querySelector('.secondary-body').onclick = e => {
            if (e.target.dataset.secEdit !== undefined) {
                const i = +e.target.dataset.secEdit;
                ui[name].editing = ui[name].editing === i ? null : i;
                render(name);
                return
            }
            if (e.target.dataset.secDelete !== undefined && confirm('Delete this item?')) {
                state[name].records.splice(+e.target.dataset.secDelete, 1);
                ui[name].editing = null;
                persist(name)
            }
        };
        el.querySelector('.secondary-body').addEventListener('blur', e => {
            const td = e.target.closest('td[contenteditable="true"]');
            if (!td) return;
            const i = +td.dataset.secI,
                h = td.dataset.secH,
                v = td.textContent.trim();
            if (state[name].records[i][h] !== v) {
                state[name].records[i][h] = v;
                persist(name)
            }
        }, true)
    });
    $('#secondaryItemForm').onsubmit = e => {
        e.preventDefault();
        const db = state[dialogDb],
            inputs = [...$('#secondaryFormFields').querySelectorAll('input')],
            rec = Object.fromEntries(db.headers.map((h, i) => [h, inputs[i].value.trim()]));
        if (dialogIndex === null) db.records.unshift(rec);
        else db.records[dialogIndex] = rec;
        persist(dialogDb);
        $('#secondaryItemDialog').close()
    };
    document.querySelectorAll('.secondary-dialog-close').forEach(b => b.onclick = () => $('#secondaryItemDialog').close());
    document.querySelectorAll('.secondary-columns-close').forEach(b => b.onclick = () => $('#secondaryColumnsDialog').close());
    $('#secondaryColumnList').onchange = e => {
        if (e.target.dataset.secCol === undefined) return;
        const i = +e.target.dataset.secCol,
            db = state[columnDb],
            old = db.headers[i],
            name = e.target.value.trim();
        if (!name || name === old || db.headers.includes(name)) {
            openColumns(columnDb);
            return
        }
        db.headers[i] = name;
        db.records.forEach(r => {
            r[name] = r[old] ?? '';
            delete r[old]
        });
        persist(columnDb);
        openColumns(columnDb)
    };
    $('#secondaryColumnList').onclick = e => {
        if (e.target.dataset.secRemoveCol === undefined) return;
        const i = +e.target.dataset.secRemoveCol,
            db = state[columnDb],
            h = db.headers[i];
        if (db.headers.length <= 1) return;
        if (confirm(`Remove column “${h}” and its data?`)) {
            db.headers.splice(i, 1);
            db.records.forEach(r => delete r[h]);
            persist(columnDb);
            openColumns(columnDb)
        }
    };
    $('#secondaryAddColumn').onclick = () => {
        const db = state[columnDb],
            name = $('#secondaryNewColumn').value.trim();
        if (!name || db.headers.includes(name)) return;
        db.headers.push(name);
        db.records.forEach(r => r[name] = '');
        persist(columnDb);
        openColumns(columnDb)
    };
    document.querySelectorAll('.database-tab').forEach(b => b.onclick = () => {
        document.querySelectorAll('.database-tab,.database-view').forEach(x => x.classList.remove('active'));
        b.classList.add('active');
        $('#' + b.dataset.dbView).classList.add('active')
    });
    const original = window.InventoryDB;
    window.InventoryDB = {
        ...original,
        getMain: () => original.get(),
        get: () => {
            const datasets = [original.get(), state.hilos, state.piel],
                headers = [...new Set(datasets.flatMap(d => d.headers)), 'Database'];
            return {
                headers,
                records: datasets.flatMap((d, i) => d.records.map(r => ({
                    ...r,
                    Database: ['Main', 'Hilos', 'Piel'][i]
                })))
            }
        }
    };
    window.addEventListener('inventory-db-updated', summary);
    summary()
})();


/* ===== part-lookup.js ===== */
(() => {
    'use strict';
    const EXCESS_KEY = 'warehouse.racks.excess.v1',
        OTHER_KEY = 'warehouse.racks.other.v1',
        RACKS_KEY = 'warehouse.racks.v3';
    const $ = s => document.querySelector(s),
        esc = s => String(s ?? '').replace(/[&<>"']/g, m => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#39;'
        } [m])),
        norm = v => String(v ?? '').trim().toUpperCase(),
        num = v => {
            const n = Number(String(v ?? '').replace(/[$,]/g, ''));
            return Number.isFinite(n) ? n : 0
        };

    function header(headers, re) {
        return headers.find(h => re.test(String(h).trim()))
    }

    function datasets() {
        const combined = window.InventoryDB?.get?.() || window.INVENTORY_SEED,
            groups = new Map();
        combined.records.forEach(r => {
            const source = r.Database || 'Main';
            if (!groups.has(source)) groups.set(source, []);
            groups.get(source).push(r)
        });
        return [...groups.entries()].map(([name, records]) => ({
            name,
            headers: combined.headers,
            records
        }))
    }

    function rackValues() {
        try {
            return JSON.parse(localStorage.getItem(RACKS_KEY)) || {}
        } catch {
            return {}
        }
    }

    function otherValues() {
        try {
            const a = JSON.parse(localStorage.getItem(OTHER_KEY) || 'null'),
                b = JSON.parse(localStorage.getItem(OTHER_KEY + '.backup') || 'null');
            return Array.isArray(a) ? a : (Array.isArray(b) ? b : [])
        } catch {
            return []
        }
    }

    function excessValues() {
        try {
            const a = JSON.parse(localStorage.getItem(EXCESS_KEY) || 'null'),
                b = JSON.parse(localStorage.getItem(EXCESS_KEY + '.backup') || 'null');
            return Array.isArray(a) ? a : (Array.isArray(b) ? b : [])
        } catch {
            return []
        }
    }

    function allParts() {
        const set = new Set();
        datasets().forEach(d => {
            const p = header(d.headers, /numero.*parte|part.*number/i);
            d.records.forEach(r => {
                if (p && r[p]) set.add(String(r[p]).trim())
            })
        });
        excessValues().forEach(r => r.part && set.add(String(r.part).trim()));
        otherValues().forEach(r => r.part && set.add(String(r.part).trim()));
        return [...set].sort((a, b) => a.localeCompare(b, undefined, {
            numeric: true
        }))
    }

    let searchableParts = [];
    function refreshList() {
        const list = $('#partLookupList');
        searchableParts = allParts();
        if (list) list.innerHTML = searchableParts.slice(0, 5000).map(v => `<option value="${esc(v)}">`).join('')
    }

    function lookup(partInput) {
        const target = norm(partInput);
        if (!target) return null;
        const matches = [],
            details = [],
            racks = rackValues(),
            locationMap = new Map();
        let defaultPack = 0;
        const ensureLocation = location => {
            const name = String(location || 'No location').trim() || 'No location';
            if (!locationMap.has(name)) locationMap.set(name, {
                location: name,
                rackQty: 0,
                excessQty: 0,
                total: 0,
                pack: 0
            });
            return locationMap.get(name)
        };
        datasets().forEach(d => {
            const p = header(d.headers, /numero.*parte|part.*number/i),
                loc = header(d.headers, /localiz|location/i),
                desc = header(d.headers, /descrip/i),
                pack = header(d.headers, /standard.*pack|pack/i),
                cost = header(d.headers, /^(costo|cost)$/i),
                um = header(d.headers, /^(um|uom)$/i),
                line = header(d.headers, /linea|line/i);
            d.records.forEach(r => {
                if (!p || norm(r[p]) !== target) return;
                const location = loc ? r[loc] : '',
                    packValue = num(pack ? r[pack] : 0);
                if (packValue && !defaultPack) defaultPack = packValue;
                matches.push({
                    database: d.name,
                    record: r
                });
                if (location) {
                    const k = `${String(location).trim()}|||${String(r[p]).trim()}`,
                        v = racks[k] || {},
                        rackQty = num(v.boxes) * packValue + num(v.extra);
                    details.push({
                        database: d.name,
                        location,
                        description: desc ? r[desc] : '',
                        pack: pack ? r[pack] : '',
                        cost: cost ? r[cost] : '',
                        um: um ? r[um] : '',
                        line: line ? r[line] : '',
                        qty: rackQty
                    });
                    const entry = ensureLocation(location);
                    entry.rackQty += rackQty;
                    entry.pack = entry.pack || packValue
                } else details.push({
                    database: d.name,
                    location: '',
                    description: desc ? r[desc] : '',
                    pack: pack ? r[pack] : '',
                    cost: cost ? r[cost] : '',
                    um: um ? r[um] : '',
                    line: line ? r[line] : '',
                    qty: 0
                })
            })
        });
        excessValues().forEach(r => {
            if (norm(r.part) !== target) return;
            const entry = ensureLocation(r.location);
            entry.excessQty += num(r.qty);
            details.push({
                database: 'Exceso',
                location: r.location,
                description: 'Racks en exceso',
                pack: '',
                cost: '',
                um: '',
                line: '',
                qty: num(r.qty)
            })
        });
        otherValues().forEach(r => {
            if (norm(r.part) !== target) return;
            const entry = ensureLocation(r.location);
            entry.excessQty += num(r.qty);
            details.push({
                database: 'Bodpatio/Otras',
                location: r.location,
                description: 'Bodpatio y otras localizaciones',
                pack: '',
                cost: '',
                um: '',
                line: '',
                qty: num(r.qty)
            })
        });
        locationMap.forEach(entry => {
            entry.total = entry.rackQty + entry.excessQty;
            entry.pack = entry.pack || defaultPack;
            entry.fullPacks = entry.pack ? Math.floor(entry.total / entry.pack) : 0;
            entry.remainder = entry.pack ? entry.total - (entry.fullPacks * entry.pack) : entry.total
        });
        const locations = [...locationMap.values()].sort((a, b) => b.total - a.total || a.location.localeCompare(b.location, undefined, {
                numeric: true
            })),
            rackTotal = locations.reduce((s, x) => s + x.rackQty, 0),
            excessTotal = locations.reduce((s, x) => s + x.excessQty, 0);
        return {
            part: partInput.trim(),
            matches,
            locations,
            details,
            rackTotal,
            excessTotal,
            total: rackTotal + excessTotal,
            defaultPack
        }
    }

    function render() {
        const out = $('#partLookupResults');
        const query = $('#partLookupInput').value.trim();
        const exact = searchableParts.find(p => norm(p) === norm(query));
        if (query && !exact) {
            const hits = searchableParts.filter(p => norm(p).includes(norm(query))).slice(0, 60);
            out.className = 'lookup-search-results';
            out.innerHTML = hits.length
                ? `<div class="lookup-match-heading">${hits.length === 60 ? 'First 60 matches' : `${hits.length} matching parts`} · Select a part to see locations and quantities</div><div class="lookup-match-list">${hits.map(p => `<button type="button" class="lookup-match-item" data-lookup-part="${esc(p)}">${esc(p)}</button>`).join('')}</div>`
                : '<div class="lookup-empty">No matching part numbers found in Inventory Database or rack lists.</div>';
            return;
        }
        const result = lookup(exact || query);
        if (!result) {
            out.className = 'lookup-empty';
            out.textContent = 'Enter a part number to see its locations, total quantity, and database information.';
            return
        }
        if (!result.matches.length && !result.details.length) {
            out.className = 'lookup-empty';
            out.textContent = 'Part number not found in Main, Hilos, Piel, Racks, or Racks en exceso.';
            return
        }
        const first = result.details.find(d => d.database !== 'Exceso') || result.details[0],
            packEstimate = result.defaultPack ? `${Math.floor(result.total/result.defaultPack).toLocaleString()} full packs + ${(result.total%result.defaultPack).toLocaleString(undefined,{maximumFractionDigits:4})} pcs` : 'No Standard Pack',
            locationHtml = result.locations.length ? result.locations.map(v => `<div class="lookup-location-row"><strong class="lookup-location">${esc(v.location)}</strong><strong class="lookup-location-qty">${v.total.toLocaleString(undefined,{maximumFractionDigits:4})}</strong><span class="lookup-pack-estimate">${v.pack?`${v.fullPacks.toLocaleString()} packs + ${v.remainder.toLocaleString(undefined,{maximumFractionDigits:4})} pcs`:'No pack estimate'}</span>${v.excessQty?`<small>Rack ${v.rackQty.toLocaleString(undefined,{maximumFractionDigits:4})} + Excess ${v.excessQty.toLocaleString(undefined,{maximumFractionDigits:4})}</small>`:''}</div>`).join('') : '<div class="lookup-location-row"><strong class="lookup-location">No location</strong><strong class="lookup-location-qty">0</strong><span></span></div>';
        out.className = '';
        out.innerHTML = `<div class="lookup-hero"><div class="lookup-hero-card"><span>Part number</span><div class="lookup-part-number">${esc(result.part)}</div></div><div class="lookup-hero-card"><span>Total quantity</span><div class="lookup-total">${result.total.toLocaleString(undefined,{maximumFractionDigits:4})}</div><div class="lookup-total-pack">${esc(packEstimate)}</div></div></div><div class="lookup-meta"><div class="lookup-meta-card"><span>Rack quantity</span><strong>${result.rackTotal.toLocaleString(undefined,{maximumFractionDigits:4})}</strong></div><div class="lookup-meta-card"><span>Excess quantity</span><strong>${result.excessTotal.toLocaleString(undefined,{maximumFractionDigits:4})}</strong></div><div class="lookup-meta-card"><span>Standard Pack</span><strong>${esc(first?.pack||result.defaultPack||'')}</strong></div><div class="lookup-meta-card"><span>Description</span><strong>${esc(first?.description||'')}</strong></div><div class="lookup-meta-card"><span>Databases</span><strong>${esc([...new Set(result.details.map(d=>d.database))].join(', '))}</strong></div><div class="lookup-meta-card"><span>Cost / UM</span><strong>${esc([first?.cost,first?.um].filter(Boolean).join(' / '))}</strong></div></div><div class="lookup-details"><div class="lookup-detail-title lookup-detail-grid"><span>Source</span><span>Location</span><span>Qty</span><span>Std. Pack Estimate</span></div>${result.details.map(d=>{const qty=num(d.qty),pack=num(d.pack)||result.defaultPack,estimate=pack?`${Math.floor(qty/pack).toLocaleString()} packs + ${(qty%pack).toLocaleString(undefined,{maximumFractionDigits:4})} pcs`:'Not available';return `<div class="lookup-detail-row source-detail"><strong>${esc(d.database)}</strong><span>${esc(d.location||'No location')}</span><strong class="source-detail-qty">${qty.toLocaleString(undefined,{maximumFractionDigits:4})}</strong><span class="source-pack-estimate">${esc(estimate)}</span></div>`}).join('')}</div>`
    }

    function open() {
        refreshList();
        $('#partLookupInput').value = '';
        render();
        $('#partLookupDialog').showModal();
        setTimeout(() => $('#partLookupInput').focus(), 50)
    }
    $('#partLookupBtn').onclick = open;
    $('#partLookupForm').onsubmit = e => {
        e.preventDefault();
        render()
    };
    $('#partLookupInput').oninput = render;
    $('#partLookupClear').addEventListener('click', () => {
        $('#partLookupInput').value = '';
        render();
        $('#partLookupInput').focus();
    });
    $('#partLookupResults').addEventListener('click', e => {
        const button = e.target.closest('[data-lookup-part]');
        if (!button) return;
        $('#partLookupInput').value = button.dataset.lookupPart;
        render();
    });
    document.querySelectorAll('.part-lookup-close').forEach(b => b.onclick = () => $('#partLookupDialog').close());
    window.addEventListener('inventory-db-updated', () => {
        if ($('#partLookupDialog').open) {
            refreshList();
            render()
        }
    });
    window.addEventListener('storage', e => {
        if ([RACKS_KEY, EXCESS_KEY, EXCESS_KEY + '.backup', OTHER_KEY, OTHER_KEY + '.backup', 'inventory.master.v1', 'inventory.hilos.v1', 'inventory.piel.v1'].includes(e.key) && $('#partLookupDialog').open) {
            refreshList();
            render()
        }
    });
})();


/* ===== warehouse-import.js ===== */
(() => {
    'use strict';
    const DATA_KEY = 'warehouse.system.csv.v1',
        RULES_KEY = 'warehouse.system.locations.v1';
    let parsed = null;
    const $ = s => document.querySelector(s),
        esc = s => String(s ?? '').replace(/[&<>"']/g, m => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#39;'
        } [m])),
        norm = v => String(v ?? '').trim().toUpperCase();
    const defaults = [{
        type: 'range',
        start: 'APC0101',
        end: 'APC0140'
    }, {
        type: 'range',
        start: 'APC0201',
        end: 'APC0240'
    }, {
        type: 'range',
        start: 'APC0302',
        end: 'APC0304'
    }, {
        type: 'exact',
        start: 'BODPATIO'
    }, {
        type: 'exact',
        start: 'PISOPC'
    }, {
        type: 'exact',
        start: 'PARTEPAQ'
    }, {
        type: 'exact',
        start: 'PCGREARS',
        category: 'Production'
    }, {
        type: 'exact',
        start: 'PCG31XX',
        category: 'Production'
    }, {
        type: 'exact',
        start: 'PCGSAVAN',
        category: 'Production'
    }, {
        type: 'exact',
        start: 'PCGT1XX2',
        category: 'Production'
    }, {
        type: 'exact',
        start: 'PCGBT1CC',
        category: 'Production'
    }];

    function rules() {
        try {
            const r = JSON.parse(localStorage.getItem(RULES_KEY));
            return Array.isArray(r) ? r : structuredClone(defaults)
        } catch {
            return structuredClone(defaults)
        }
    }

    function saveRules(r) {
        localStorage.setItem(RULES_KEY, JSON.stringify(r));
        renderRules();
        renderPreview();
        window.dispatchEvent(new CustomEvent('warehouse-data-updated'))
    }

    function parseCSVExact(text) {
        const rows = [];
        let row = [],
            cell = '',
            quote = false;
        for (let i = 0; i < text.length; i++) {
            const ch = text[i];
            if (ch === '"') {
                if (quote && text[i + 1] === '"') {
                    cell += '"';
                    i++
                } else quote = !quote
            } else if (ch === ',' && !quote) {
                row.push(cell);
                cell = ''
            } else if ((ch === '\n' || ch === '\r') && !quote) {
                if (ch === '\r' && text[i + 1] === '\n') i++;
                row.push(cell);
                rows.push(row);
                row = [];
                cell = ''
            } else cell += ch
        }
        if (cell !== '' || row.length) {
            row.push(cell);
            rows.push(row)
        }
        return rows
    }

    function detect(rows) {
        let headerIndex = rows.findIndex(r => norm(r[0]) === 'SITE' && norm(r[1]) === 'LOCATION' && norm(r[2]) === 'ITEM');
        if (headerIndex < 0) headerIndex = 4;
        const header = rows[headerIndex] || [],
            data = [];
        for (let i = headerIndex + 2; i < rows.length; i++) {
            const r = rows[i];
            if (!r || !r.some(v => v !== '')) continue;
            if (!String(r[0] ?? '').trim() || !String(r[1] ?? '').trim()) continue;
            data.push({
                rowNumber: i + 1,
                values: r
            })
        }
        return {
            headerIndex,
            header,
            data
        }
    }

    function locationMatches(loc) {
        const v = norm(loc);
        return rules().some(r => {
            if (r.type === 'exact') return v === norm(r.start);
            const m = v.match(/^([A-Z]+)(\d+)$/),
                a = norm(r.start).match(/^([A-Z]+)(\d+)$/),
                b = norm(r.end).match(/^([A-Z]+)(\d+)$/);
            return m && a && b && m[1] === a[1] && a[1] === b[1] && Number(m[2]) >= Number(a[2]) && Number(m[2]) <= Number(b[2])
        })
    }

    function selectedRows() {
        if (!parsed) return [];
        return parsed.data.filter(x => locationMatches(x.values[1]))
    }

    function persist(file, text, rows) {
        const d = detect(rows);
        parsed = {
            name: file.name,
            size: file.size,
            lastModified: file.lastModified,
            importedAt: new Date().toISOString(),
            rawText: text,
            rows,
            headerIndex: d.headerIndex,
            header: d.header,
            data: d.data
        };
        try {
            localStorage.setItem(DATA_KEY, JSON.stringify(parsed))
        } catch {
            parsed.rawText = '';
            localStorage.setItem(DATA_KEY, JSON.stringify(parsed))
        }
        window.dispatchEvent(new CustomEvent('warehouse-data-updated'));
        renderPreview()
    }

    function load() {
        try {
            parsed = JSON.parse(localStorage.getItem(DATA_KEY) || 'null')
        } catch {
            parsed = null
        }
        renderPreview();
        renderRules()
    }

    function displayHeaders() {
        if (!parsed) return [];
        const h = parsed.header.slice();
        return h.map((v, i) => v || `Column ${i+1}`)
    }

    function renderPreview() {
        const panel = $('#warehouseImportPanel');
        if (!panel) return;
        if (!parsed) {
            $('#warehouseFileMeta').textContent = 'No warehouse CSV imported.';
            $('#warehousePreviewHead').innerHTML = '';
            $('#warehousePreviewBody').innerHTML = '<tr><td>Import a CSV file to preview warehouse inventory.</td></tr>';
            $('#warehousePreviewSummary').textContent = '';
            return
        }
        const q = $('#warehousePreviewSearch').value.trim().toLowerCase(),
            all = selectedRows(),
            rows = all.filter(x => !q || x.values.some(v => String(v).toLowerCase().includes(q))),
            headers = displayHeaders();
        $('#warehouseFileMeta').textContent = `${parsed.name} • ${(parsed.size/1024).toFixed(1)} KB • imported ${new Date(parsed.importedAt).toLocaleString()} • source rows ${parsed.rows.length}`;
        $('#warehousePreviewHead').innerHTML = '<tr>' + headers.map(h => `<th>${esc(h)}</th>`).join('') + '</tr>';
        $('#warehousePreviewBody').innerHTML = rows.slice(0, 1000).map(x => '<tr>' + headers.map((_, i) => `<td title="${esc(x.values[i]??'')}" class="${i>=4&&i<=6?'raw-number':''}">${esc(x.values[i]??'')}</td>`).join('') + '</tr>').join('') || `<tr><td colspan="${headers.length}">No rows match the active location rules.</td></tr>`;
        $('#warehousePreviewSummary').textContent = `${rows.length} matching rows${rows.length>1000?' • first 1,000 shown':''}`
    }

    function renderRules() {
        const r = rules();
        $('#warehouseLocationRules').innerHTML = r.map((x, i) => `<div class="location-rule"><span>${x.category==='Production'?'Production':(x.type==='range'?'Range':'Exact')}</span><strong>${esc(x.type==='range'?`${x.start} – ${x.end}`:x.start)}</strong><button class="danger" data-rule-delete="${i}" type="button">Remove</button></div>`).join('')
    }
    async function importFile(file) {
        const text = await file.text(),
            rows = parseCSVExact(text);
        persist(file, text, rows)
    }
    $('#warehouseCsvInput').onchange = async e => {
        const f = e.target.files[0];
        if (f) await importFile(f);
        e.target.value = ''
    };
    $('#warehousePreviewSearch').oninput = renderPreview;
    $('#warehouseLocationsBtn').onclick = () => {
        $('#warehouseLocationsDialog').showModal();
        renderRules()
    };
    document.querySelectorAll('.warehouse-locations-close').forEach(b => b.onclick = () => $('#warehouseLocationsDialog').close());
    $('#warehouseRuleType').onchange = e => $('#warehouseRuleEnd').hidden = e.target.value !== 'range';
    $('#warehouseAddRule').onclick = () => {
        const type = $('#warehouseRuleType').value,
            start = $('#warehouseRuleStart').value.trim().toUpperCase(),
            end = $('#warehouseRuleEnd').value.trim().toUpperCase();
        if (!start || type === 'range' && !end) return alert('Enter the location or complete range.');
        const r = rules();
        r.push({
            type,
            start,
            ...(type === 'range' ? {
                end
            } : {})
        });
        saveRules(r);
        $('#warehouseRuleStart').value = '';
        $('#warehouseRuleEnd').value = ''
    };
    $('#warehouseLocationRules').onclick = e => {
        if (e.target.dataset.ruleDelete === undefined) return;
        const r = rules();
        r.splice(+e.target.dataset.ruleDelete, 1);
        saveRules(r)
    };
    $('#warehouseResetRules').onclick = () => saveRules(structuredClone(defaults));
    $('#warehouseClearBtn').onclick = () => {
        if (parsed && confirm('Clear the imported warehouse CSV?')) {
            parsed = null;
            localStorage.removeItem(DATA_KEY);
            renderPreview();
            window.dispatchEvent(new CustomEvent('warehouse-data-updated'))
        }
    };
    window.WarehouseCSV = {
        getRaw: () => parsed ? structuredClone(parsed) : null,
        getSelected: () => ({
            headers: displayHeaders(),
            rows: selectedRows().map(x => x.values.slice()),
            rules: rules()
        })
    };
    window.addEventListener('storage', e => {
        if (e.key === DATA_KEY || e.key === RULES_KEY) load()
    });
    load()
})();


/* ===== inventory-report.js ===== */
(() => {
    'use strict';
    const RACK_KEY = 'warehouse.racks.v3',
        EXCESS_KEY = 'warehouse.racks.excess.v1',
        OTHER_KEY = 'warehouse.racks.other.v1';
    let selected = 'Main',
        sort = {
            column: null,
            dir: 'asc'
        },
        columnFilters = {},
        filterColumn = 'part',
        draftFilters = {};
    const $ = s => document.querySelector(s),
        esc = s => String(s ?? '').replace(/[&<>"']/g, m => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#39;'
        } [m])),
        norm = v => String(v ?? '').trim().toUpperCase(),
        num = v => {
            const n = Number(String(v ?? '').replace(/[$,]/g, ''));
            return Number.isFinite(n) ? n : 0
        },
        header = (h, re) => h.find(x => re.test(String(x).trim()));

    function stored(key, fallback) {
        try {
            const a = JSON.parse(localStorage.getItem(key) || 'null'),
                b = JSON.parse(localStorage.getItem(key + '.backup') || 'null');
            return a ?? b ?? fallback
        } catch {
            return fallback
        }
    }

    function combined() {
        return window.InventoryDB?.get?.() || window.INVENTORY_SEED
    }

    function sourceData() {
        if (selected === 'Main') return window.InventoryDB?.getMain?.() || window.INVENTORY_SEED;
        const all = combined();
        return {
            headers: all.headers,
            records: all.records.filter(r => r.Database === selected)
        }
    }

    function packMap() {
        const d = combined(),
            p = header(d.headers, /numero.*parte|part.*number/i),
            pack = header(d.headers, /standard.*pack|^pack$/i),
            m = new Map();
        d.records.forEach(r => {
            const k = norm(r[p]);
            if (k && !m.has(k) && pack) m.set(k, num(r[pack]))
        });
        return m
    }

    function physicalMap() {
        const map = new Map(),
            add = (part, qty) => {
                const k = norm(part);
                if (k) map.set(k, (map.get(k) || 0) + num(qty))
            },
            packs = packMap(),
            rack = stored(RACK_KEY, {});
        Object.entries(rack).forEach(([key, v]) => {
            const part = key.split('|||').slice(1).join('|||');
            add(part, num(v.boxes) * (packs.get(norm(part)) || 0) + num(v.extra))
        });
        stored(EXCESS_KEY, []).forEach(r => add(r.part, r.qty));
        stored(OTHER_KEY, []).forEach(r => add(r.part, r.qty));
        return map
    }

    function warehouseMaps() {
        const system = new Map(),
            production = new Map(),
            add = (map, part, qty) => {
                const k = norm(part);
                if (k) map.set(k, (map.get(k) || 0) + num(qty))
            },
            source = window.WarehouseCSV?.getSelected?.();
        if (!source?.rows?.length) return {
            system,
            production
        };
        const headers = source.headers || [],
            find = re => headers.findIndex(h => re.test(String(h).trim())),
            locationIndex = find(/^location$/i),
            itemIndex = find(/^item(?:\s*number)?$/i),
            qtyIndex = find(/^qty\s*on\s*hand$/i);
        if (locationIndex < 0 || itemIndex < 0 || qtyIndex < 0) return {
            system,
            production
        };
        const nonProduction = location => {
                const v = norm(location);
                if (['BODPATIO', 'PISOPC', 'PARTEPAQ'].includes(v)) return true;
                const m = v.match(/^APC(\d{4})$/);
                if (!m) return false;
                const n = Number(m[1]);
                return (n >= 101 && n <= 140) || (n >= 201 && n <= 240) || (n >= 302 && n <= 304)
            },
            productionLocations = new Set(['PCGREARS', 'PCG31XX', 'PCGSAVAN', 'PCGT1XX2', 'PCGBT1CC']);
        source.rows.forEach(row => {
            const location = row[locationIndex],
                part = row[itemIndex],
                qty = row[qtyIndex];
            if (nonProduction(location)) add(system, part, qty);
            if (productionLocations.has(norm(location))) add(production, part, qty)
        });
        return {
            system,
            production
        }
    }

    function buildRows() {
        const d = sourceData(),
            p = header(d.headers, /numero.*parte|part.*number/i);
        if (!p) return [];
        const desc = header(d.headers, /descrip/i),
            cost = header(d.headers, /^(costo|cost)$/i),
            weight = header(d.headers, /peso|weight/i),
            pack = header(d.headers, /standard.*pack|^pack$/i),
            loc = header(d.headers, /localiz|location/i),
            line = header(d.headers, /linea|line/i),
            daily = header(d.headers, /^daily$/i),
            physical = physicalMap(),
            warehouse = selected === 'Main' ? warehouseMaps() : {
                system: new Map(),
                production: new Map()
            },
            systems = warehouse.system,
            production = warehouse.production,
            group = new Map();
        d.records.forEach(r => {
            const part = String(r[p] ?? '').trim();
            if (!part) return;
            const k = norm(part);
            if (!group.has(k)) group.set(k, {
                part,
                description: desc ? r[desc] : '',
                cost: cost ? r[cost] : '',
                weight: weight ? r[weight] : '',
                pack: pack ? r[pack] : '',
                locations: new Set(),
                lines: new Set(),
                daily: daily ? r[daily] : ''
            });
            const g = group.get(k);
            if (loc && r[loc]) g.locations.add(String(r[loc]));
            if (line && r[line]) g.lines.add(String(r[line]));
            if (!g.pack && pack && r[pack]) g.pack = r[pack]
        });
        return [...group.values()].map(g => {
            const fisico = physical.get(norm(g.part)) || 0,
                system = systems.get(norm(g.part)) || 0,
                diff = fisico - system,
                pk = num(g.pack);
            return {
                linea: [...g.lines].join(', '),
                location: [...g.locations].join(', '),
                part: g.part,
                description: g.description,
                cost: g.cost,
                weight: g.weight,
                pack: g.pack,
                fisico,
                system,
                diff,
                qohDiff: pk ? diff / pk : 0,
                gainLoss: num(g.cost) * diff,
                qohPhysical: pk ? fisico / pk : 0,
                systemProd: production.get(norm(g.part)) || 0,
                qohProd: pk ? (production.get(norm(g.part)) || 0) / pk : 0,
                daily: g.daily,
                dailyShift: num(g.daily) / 2,
                doh: num(g.daily) ? fisico / num(g.daily) : 0,
                status: system === 0 ? 'Sin Inventario' : diff === 0 ? 'Balanceado' : diff > 0 ? 'Sobrante' : 'Faltante'
            }
        })
    }
    const columns = [
        ['Línea', 'linea'],
        ['Localización', 'location'],
        ['Numero De Parte', 'part'],
        ['Descripción', 'description'],
        ['Costo', 'cost'],
        ['Peso', 'weight'],
        ['Pack', 'pack'],
        ['Fisico', 'fisico'],
        ['Sistema', 'system'],
        ['Dif', 'diff'],
        ['QOH DIF', 'qohDiff'],
        ['Ganancia / Perdida', 'gainLoss'],
        ['QOH Fisico', 'qohPhysical'],
        ['Sistema Prod.', 'systemProd'],
        ['QOH Prod.', 'qohProd'],
        ['Daily', 'daily'],
        ['Daily Turno', 'dailyShift'],
        ['DOH', 'doh'],
        ['Status', 'status']
    ];
    const numeric = new Set(['fisico', 'system', 'diff', 'qohDiff', 'gainLoss', 'qohPhysical', 'systemProd', 'qohProd', 'daily', 'dailyShift', 'doh']);

    function format(key, v) {
        if (['cost', 'gainLoss'].includes(key)) return num(v).toLocaleString(undefined, {
            style: 'currency',
            currency: 'USD',
            maximumFractionDigits: 4
        });
        if (numeric.has(key)) return num(v).toLocaleString(undefined, {
            maximumFractionDigits: 4
        });
        return String(v ?? '')
    }

    function filterText(key, value) {
        return format(key, value)
    }

    function passesColumnFilters(row) {
        return Object.entries(columnFilters).every(([key, allowed]) => !allowed?.length || allowed.includes(filterText(key, row[key])))
    }

    function filteredRows(includeCurrent = true) {
        const q = $('#inventoryReportSearch').value.trim().toLowerCase();
        return buildRows().filter(r => (!q || Object.values(r).some(v => String(v).toLowerCase().includes(q))) && (!includeCurrent || passesColumnFilters(r)))
    }

    function uniqueValues(key) {
        const counts = new Map();
        filteredRows(false).filter(r => Object.entries(columnFilters).every(([k, a]) => k === key || !a?.length || a.includes(filterText(k, r[k])))).forEach(r => {
            const v = filterText(key, r[key]);
            counts.set(v, (counts.get(v) || 0) + 1)
        });
        return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0], undefined, {
            numeric: true,
            sensitivity: 'base'
        }))
    }

    function renderFilterColumns() {
        const active = Object.fromEntries(Object.entries(draftFilters).filter(([, v]) => v?.length));
        $('#inventoryFilterColumns').innerHTML = columns.map(([label, key]) => `<button type="button" class="inventory-filter-column${filterColumn===key?' active':''}" data-filter-column="${key}"><span>${label}</span>${active[key]?`<span class="filter-badge">${active[key].length}</span>`:''}</button>`).join('')
    }

    function renderFilterValues() {
        const search = $('#inventoryFilterSearch').value.trim().toLowerCase(),
            values = uniqueValues(filterColumn).filter(([v]) => v.toLowerCase().includes(search)),
            selectedValues = draftFilters[filterColumn] || [];
        $('#inventoryFilterValueList').innerHTML = values.map(([value, count]) => `<label class="inventory-filter-value"><input type="checkbox" data-filter-value="${esc(value)}" ${selectedValues.includes(value)?'checked':''}><span>${esc(value||'(Blank)')}</span><small>${count}</small></label>`).join('') || '<div class="lookup-empty">No values found.</div>'
    }

    function updateFilterStatus() {
        if (!$('#inventoryFilterBtn')) return;
        const count = Object.values(columnFilters).filter(v => v?.length).length;
        $('#inventoryFilterCount').textContent = count ? `(${count})` : '';
        $('#inventoryFilterBtn').classList.toggle('active', count > 0);
        $('#inventoryClearFilters').disabled = count === 0
    }

    function openFilters() {
        draftFilters = structuredClone(columnFilters);
        filterColumn = filterColumn && columns.some(([, k]) => k === filterColumn) ? filterColumn : 'part';
        $('#inventoryFilterSearch').value = '';
        renderFilterColumns();
        renderFilterValues();
        $('#inventoryFilterDialog').showModal()
    }

    function render() {
        let rows = filteredRows(true);
        if (sort.column) {
            const key = sort.column,
                d = sort.dir === 'asc' ? 1 : -1;
            rows.sort((a, b) => {
                if (numeric.has(key) || ['cost', 'weight', 'pack'].includes(key)) return (num(a[key]) - num(b[key])) * d;
                return String(a[key] ?? '').localeCompare(String(b[key] ?? ''), undefined, {
                    numeric: true,
                    sensitivity: 'base'
                }) * d
            })
        }
        const columnRow = '<tr class="inventory-column-row">' + columns.map(([label, key]) => `<th class="${columnFilters[key]?.length?'filtered-column':''}"><button class="sort-btn${sort.column===key?' active':''}" data-report-sort="${key}" type="button">${label}<span>${sort.column===key?(sort.dir==='asc'?'▲':'▼'):'↕'}</span></button></th>`).join('') + '</tr>',
            groupRow = selected === 'Main' ? '<tr class="inventory-column-groups"><th colspan="7" class="item-columns-group">Item Information</th><th colspan="5" class="warehouse-columns-group">Warehouse Information</th><th colspan="7" class="production-columns-group">Production Information</th></tr>' : '';
        $('#inventoryReportHead').innerHTML = groupRow + columnRow;
        $('#inventoryReportBody').innerHTML = rows.map(r => '<tr>' + columns.map(([, key]) => {
            const n = num(r[key]),
                cls = numeric.has(key) ? 'num ' : '';
            return `<td class="${cls}${key==='fisico'?'physical ':''}${key==='diff'?(n>0?'positive':n<0?'negative':''):''}" title="${esc(format(key,r[key]))}">${esc(format(key,r[key]))}</td>`
        }).join('') + '</tr>').join('') || '<tr><td colspan="19">No inventory records found.</td></tr>';
        $('#inventoryReportSummary').textContent = `Showing all ${rows.length} ${selected} inventory records`;
        $('#inventoryReportTitle').textContent = `${selected} inventory`;
        $('#inventoryReportView').classList.toggle('main-inventory-selected', selected === 'Main');
        $('#inventoryReportUpdated').textContent = `Fisico updated from Rack Entry • ${new Date().toLocaleTimeString()}`;
        updateFilterStatus()
    }

    function csv() {
        const rows = buildRows();
        return '\ufeff' + [columns.map(x => x[0]), ...rows.map(r => columns.map(([, k]) => format(k, r[k])))].map(a => a.map(v => {
            v = String(v);
            return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v
        }).join(',')).join('\r\n')
    }

    function download() {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([csv()], {
            type: 'text/csv;charset=utf-8'
        }));
        a.download = `inventory-${selected.toLowerCase()}.csv`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000)
    }
    document.querySelectorAll('.inventory-report-tab').forEach(b => b.onclick = () => {
        document.querySelectorAll('.inventory-report-tab').forEach(x => x.classList.remove('active'));
        b.classList.add('active');
        selected = b.dataset.reportDb;
        sort = {
            column: null,
            dir: 'asc'
        };
        columnFilters = {};
        render()
    });
    $('#inventoryReportSearch').oninput = render;
    $('#inventoryFilterBtn').onclick = openFilters;
    $('#inventoryClearFilters').onclick = () => {
        columnFilters = {};
        render()
    };
    document.querySelectorAll('.inventory-filter-close').forEach(b => b.onclick = () => $('#inventoryFilterDialog').close());
    $('#inventoryFilterColumns').onclick = e => {
        const b = e.target.closest('[data-filter-column]');
        if (!b) return;
        filterColumn = b.dataset.filterColumn;
        $('#inventoryFilterSearch').value = '';
        renderFilterColumns();
        renderFilterValues()
    };
    $('#inventoryFilterSearch').oninput = renderFilterValues;
    $('#inventoryFilterValueList').onchange = e => {
        const cb = e.target.closest('[data-filter-value]');
        if (!cb) return;
        const value = cb.dataset.filterValue,
            current = new Set(draftFilters[filterColumn] || []);
        cb.checked ? current.add(value) : current.delete(value);
        draftFilters[filterColumn] = [...current];
        renderFilterColumns()
    };
    $('#inventoryFilterSelectAll').onclick = () => {
        draftFilters[filterColumn] = uniqueValues(filterColumn).map(x => x[0]);
        renderFilterColumns();
        renderFilterValues()
    };
    $('#inventoryFilterClearColumn').onclick = () => {
        delete draftFilters[filterColumn];
        renderFilterColumns();
        renderFilterValues()
    };
    $('#inventoryApplyFilters').onclick = () => {
        columnFilters = structuredClone(draftFilters);
        $('#inventoryFilterDialog').close();
        render()
    };
    $('#inventoryReportExport').onclick = download;
    $('#inventoryReportHead').onclick = e => {
        const b = e.target.closest('[data-report-sort]');
        if (!b) return;
        const key = b.dataset.reportSort;
        if (sort.column === key) sort.dir = sort.dir === 'asc' ? 'desc' : 'asc';
        else sort = {
            column: key,
            dir: 'asc'
        };
        render()
    };
    window.addEventListener('inventory-db-updated', render);
    window.addEventListener('warehouse-data-updated', () => {
        if (selected === 'Main') render()
    });
    window.addEventListener('storage', e => {
        if ([RACK_KEY, EXCESS_KEY, EXCESS_KEY + '.backup', OTHER_KEY, OTHER_KEY + '.backup', 'inventory.master.v1', 'inventory.hilos.v1', 'inventory.piel.v1'].includes(e.key)) render()
    });
    document.querySelector('[data-view="inventoryReportView"]')?.addEventListener('click', () => setTimeout(render, 0));
    render()
})();


/* ===== rack.js ===== */
(() => {
    'use strict';
    const KEY = 'warehouse.racks.v3',
        EXCESS_KEY = 'warehouse.racks.excess.v1',
        OTHER_KEY = 'warehouse.racks.other.v1';
    let values = {},
        excess = [],
        otherEntries = [],
        editingExcessIndex = null,
        editingOtherIndex = null;
    const $ = s => document.querySelector(s),
        esc = s => String(s ?? '').replace(/[&<>"']/g, m => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#39;'
        } [m]));

    function inventory() {
        return window.InventoryDB?.get?.() || window.INVENTORY_SEED
    }

    function findHeader(headers, re) {
        return headers.find(h => re.test(String(h).trim()))
    }

    function schema() {
        const d = inventory();
        return {
            d,
            location: findHeader(d.headers, /^(localizaci[oó]n|localizacion|location)$/i),
            part: findHeader(d.headers, /numero.*parte|part.*number/i) || d.headers[0],
            pack: findHeader(d.headers, /standard.*pack|pack/i)
        }
    }

    function rowKey(location, part) {
        return `${location}|||${part}`
    }

    function load() {
        try {
            values = JSON.parse(localStorage.getItem(KEY)) || {}
        } catch {
            values = {}
        }
        try {
            const current = JSON.parse(localStorage.getItem(EXCESS_KEY) || 'null'),
                legacy = JSON.parse(localStorage.getItem('warehouse.racks.excess') || 'null'),
                backup = JSON.parse(localStorage.getItem(EXCESS_KEY + '.backup') || 'null');
            excess = Array.isArray(current) ? current : (Array.isArray(backup) ? backup : (Array.isArray(legacy) ? legacy : []));
            excess = excess.filter(r => r && r.location && r.part).map(r => ({
                ...r,
                location: String(r.location),
                part: String(r.part),
                qty: String(r.qty ?? '0')
            }));
            if (excess.length) localStorage.setItem(EXCESS_KEY, JSON.stringify(excess))
        } catch {
            excess = []
        }
        try {
            const current = JSON.parse(localStorage.getItem(OTHER_KEY) || 'null'),
                backup = JSON.parse(localStorage.getItem(OTHER_KEY + '.backup') || 'null');
            otherEntries = Array.isArray(current) ? current : (Array.isArray(backup) ? backup : []);
            otherEntries = otherEntries.filter(r => r && r.location && r.part).map(r => ({
                ...r,
                location: String(r.location),
                part: String(r.part),
                qty: String(r.qty ?? '0')
            }));
            if (otherEntries.length) {
                const payload = JSON.stringify(otherEntries);
                localStorage.setItem(OTHER_KEY, payload);
                localStorage.setItem(OTHER_KEY + '.backup', payload)
            }
        } catch {
            otherEntries = []
        }
        render()
    }

    function save() {
        localStorage.setItem(KEY, JSON.stringify(values));
        renderSummary();
        renderExcess();
        renderOther()
    }

    function sourceRows() {
        const s = schema();
        if (!s.location || !s.pack) return [];
        return s.d.records.map((r, index) => ({
            index,
            location: String(r[s.location] ?? '').trim(),
            part: String(r[s.part] ?? '').trim(),
            pack: Number(String(r[s.pack] ?? '').replace(/,/g, '')) || 0
        })).filter(r => r.location && r.part).sort((a, b) => a.location.localeCompare(b.location, undefined, {
            numeric: true,
            sensitivity: 'base'
        }) || a.part.localeCompare(b.part, undefined, {
            numeric: true,
            sensitivity: 'base'
        }))
    }

    function quantities(r) {
        const v = values[rowKey(r.location, r.part)] || {},
            boxes = Math.max(0, Number(v.boxes) || 0),
            extra = Math.max(0, Number(v.extra) || 0);
        return {
            boxes: v.boxes ?? '',
            extra: v.extra ?? '',
            qty: r.pack * boxes + extra
        }
    }

    function render() {
        const q = $('#rackSearch').value.trim().toLowerCase(),
            rows = sourceRows().filter(r => !q || r.location.toLowerCase().includes(q) || r.part.toLowerCase().includes(q));
        $('#rackBody').innerHTML = rows.map(r => {
            const k = rowKey(r.location, r.part),
                v = quantities(r),
                entered = Number(v.boxes) || Number(v.extra);
            return `<tr class="${entered?'rack-row-entered':''}" data-key="${esc(k)}" data-pack="${r.pack}"><td title="${esc(r.location)}">${esc(r.location)}</td><td title="${esc(r.part)}">${esc(r.part)}</td><td><input class="rack-input" data-field="boxes" type="number" min="0" step="1" inputmode="numeric" value="${esc(v.boxes)}" aria-label="Cajas for ${esc(r.part)}"></td><td><input class="rack-input" data-field="extra" type="number" min="0" step="1" inputmode="numeric" value="${esc(v.extra)}" aria-label="Extra for ${esc(r.part)}"></td><td class="rack-qty">${v.qty}</td></tr>`
        }).join('') || '<tr><td colspan="5">No matching inventory locations and part numbers.</td></tr>';
        renderSummary();
        renderExcess();
        renderOther()
    }

    function renderSummary() {
        const all = sourceRows(),
            entered = all.filter(r => {
                const v = values[rowKey(r.location, r.part)] || {};
                return Number(v.boxes) || Number(v.extra)
            }),
            total = entered.reduce((sum, r) => sum + quantities(r).qty, 0);
        $('#rackSummary').textContent = `${all.length} rack rows • ${entered.length} entered • ${total} total pieces`
    }

    function update(input) {
        const tr = input.closest('tr'),
            k = tr.dataset.key,
            field = input.dataset.field,
            raw = input.value.trim(),
            n = raw === '' ? '' : Math.max(0, Math.floor(Number(raw) || 0));
        values[k] = values[k] || {
            boxes: '',
            extra: ''
        };
        values[k][field] = n;
        if (values[k].boxes === '' && values[k].extra === '') delete values[k];
        save();
        const boxes = Math.max(0, Number(values[k]?.boxes) || 0),
            extra = Math.max(0, Number(values[k]?.extra) || 0),
            pack = Number(tr.dataset.pack) || 0;
        tr.querySelector('.rack-qty').textContent = pack * boxes + extra;
        tr.classList.toggle('rack-row-entered', Boolean(boxes || extra))
    }

    function saveExcess() {
        const payload = JSON.stringify(excess);
        try {
            localStorage.setItem(EXCESS_KEY, payload);
            localStorage.setItem(EXCESS_KEY + '.backup', payload)
        } catch (err) {
            alert('Racks en exceso could not be saved in this browser. Check private browsing or storage settings.');
            console.error(err)
        }
        renderExcess()
    }

    function fillExcessLists() {
        const s = schema(),
            locations = [...new Set(s.d.records.map(r => String(r[s.location] ?? '').trim()).filter(Boolean))].sort(),
            parts = [...new Set(s.d.records.map(r => String(r[s.part] ?? '').trim()).filter(Boolean))].sort();
        $('#excessLocations').innerHTML = locations.map(v => `<option value="${esc(v)}">`).join('');
        $('#excessParts').innerHTML = parts.map(v => `<option value="${esc(v)}">`).join('')
    }

    function inventoryPart(number) {
        const s = schema();
        return s.d.records.find(r => String(r[s.part] ?? '').trim().toLowerCase() === String(number ?? '').trim().toLowerCase())
    }

    function renderExcess() {
        const q = $('#rackSearch').value.trim().toLowerCase(),
            rows = excess.map((r, i) => ({
                ...r,
                _i: i
            })).filter(r => !q || r.location.toLowerCase().includes(q) || r.part.toLowerCase().includes(q));
        $('#excessBody').innerHTML = rows.map(r => `<tr><td title="${esc(r.location)}">${esc(r.location)}</td><td title="${esc(r.part)}">${esc(r.part)}</td><td>${esc(r.qty)}</td><td class="actions"><button data-excess-edit="${r._i}" type="button">Edit</button> <button class="danger" data-excess-delete="${r._i}" type="button">Delete</button></td></tr>`).join('') || '<tr><td colspan="4">No excess rack entries.</td></tr>';
        $('#excessSummary').textContent = `${excess.length} excess entries`
    }

    function saveOther() {
        const payload = JSON.stringify(otherEntries);
        try {
            localStorage.setItem(OTHER_KEY, payload);
            localStorage.setItem(OTHER_KEY + '.backup', payload)
        } catch (err) {
            alert('Bodpatio y otras localizaciones could not be saved in this browser.');
            console.error(err)
        }
        renderOther();
        window.dispatchEvent(new CustomEvent('inventory-db-updated'))
    }

    function renderOther() {
        const q = $('#rackSearch').value.trim().toLowerCase(),
            rows = otherEntries.map((r, i) => ({
                ...r,
                _i: i
            })).filter(r => !q || String(r.location).toLowerCase().includes(q) || String(r.part).toLowerCase().includes(q));
        $('#otherBody').innerHTML = rows.map(r => `<tr><td title="${esc(r.location)}">${esc(r.location)}</td><td title="${esc(r.part)}">${esc(r.part)}</td><td>${esc(r.qty)}</td><td class="actions"><button data-other-edit="${r._i}" type="button">Edit</button> <button class="danger" data-other-delete="${r._i}" type="button">Delete</button></td></tr>`).join('') || '<tr><td colspan="4">No entries.</td></tr>';
        $('#otherSummary').textContent = `${otherEntries.length} entries`
    }

    function openOther(index = null) {
        editingOtherIndex = index;
        $('#otherForm').reset();
        $('#otherDialogTitle').textContent = index === null ? 'Add Bodpatio y otras localizaciones' : 'Edit Bodpatio y otras localizaciones';
        if (index === null) $('#otherQty').value = '0';
        else {
            const r = otherEntries[index];
            $('#otherLocation').value = r.location;
            $('#otherPart').value = r.part;
            $('#otherQty').value = r.qty
        }
        $('#otherDialog').showModal()
    }
    async function importOtherCSV(file) {
        const parsed = parseCSV((await file.text()).replace(/^\ufeff/, ''));
        if (parsed.length < 2) {
            alert('The CSV is empty or has no data rows.');
            return
        }
        const headers = parsed[0].map(normalizeHeader),
            locIndex = headers.findIndex(h => ['loc', 'rack', 'localizacion', 'location'].includes(h)),
            partIndex = headers.findIndex(h => ['part', 'item', 'numerodeparte', 'partnumber'].includes(h)),
            qtyIndex = headers.findIndex(h => ['qty', 'quantity', 'amount'].includes(h));
        if (locIndex < 0 || partIndex < 0 || qtyIndex < 0) {
            alert('CSV must contain Loc/Location, Part/Item, and Qty/Amount columns.');
            return
        }
        const imported = [],
            warnings = [];
        parsed.slice(1).forEach((row, n) => {
            const location = String(row[locIndex] ?? '').trim(),
                part = String(row[partIndex] ?? '').trim(),
                qty = String(row[qtyIndex] ?? '').trim();
            if (!location && !part && !qty) return;
            if (!location || !part || qty === '' || !Number.isFinite(Number(qty))) {
                warnings.push(`Row ${n+2} could not be imported`);
                return
            }
            imported.push({
                id: crypto.randomUUID?.() || `${Date.now()}-${n}`,
                location,
                part,
                qty,
                createdAt: new Date().toISOString(),
                source: 'CSV'
            })
        });
        otherEntries = imported;
        saveOther();
        $('#rackImportReport').innerHTML = `<div class="import-summary"><div><strong>${imported.length}</strong><span>Rows imported</span></div><div><strong>${warnings.length}</strong><span>Invalid rows</span></div><div><strong>${parsed.length-1}</strong><span>CSV rows</span></div><div><strong>${imported.length===parsed.length-1?'Yes':'No'}</strong><span>Exact count</span></div></div><p>Bodpatio y otras localizaciones was replaced with the imported CSV in source order. Duplicates and decimal quantities were preserved.</p>${warnings.length?`<div class="import-warnings">${warnings.map(w=>`<div>${esc(w)}</div>`).join('')}</div>`:''}`;
        $('#rackImportDialog').showModal()
    }
    async function importExcessCSV(file) {
        const parsed = parseCSV((await file.text()).replace(/^\ufeff/, ''));
        if (parsed.length < 2) {
            alert('The CSV is empty or has no data rows.');
            return
        }
        const headers = parsed[0].map(normalizeHeader),
            locIndex = headers.findIndex(h => ['loc', 'rack', 'localizacion', 'location'].includes(h)),
            partIndex = headers.findIndex(h => ['part', 'item', 'numerodeparte', 'partnumber'].includes(h)),
            qtyIndex = headers.findIndex(h => ['qty', 'quantity', 'amount'].includes(h));
        if (locIndex < 0 || partIndex < 0 || qtyIndex < 0) {
            alert('CSV must contain Loc, Part, and Qty columns.');
            return
        }
        const imported = [];
        let invalid = 0;
        const warnings = [];
        parsed.slice(1).forEach((row, n) => {
            const location = String(row[locIndex] ?? '').trim(),
                part = String(row[partIndex] ?? '').trim(),
                raw = String(row[qtyIndex] ?? '').trim();
            if (!location && !part && !raw) return;
            const qty = Number(raw);
            if (!location || !part || raw === '' || !Number.isFinite(qty)) {
                invalid++;
                warnings.push(`Row ${n+2}: could not import ${location || '(blank Loc)'} / ${part || '(blank Part)'} / ${raw || '(blank Qty)'}`);
                return
            }
            imported.push({
                id: crypto.randomUUID?.() || `${Date.now()}-${n}`,
                location,
                part,
                qty: raw,
                createdAt: new Date().toISOString(),
                source: 'CSV',
                sourceRow: n + 2
            })
        });
        if (imported.length || parsed.length > 1) {
            excess = imported;
            saveExcess()
        }
        const report = $('#rackImportReport');
        report.innerHTML = `<div class="import-summary"><div><strong>${imported.length}</strong><span>Rows imported</span></div><div><strong>${invalid}</strong><span>Invalid rows</span></div><div><strong>${parsed.length-1}</strong><span>CSV data rows</span></div><div><strong>${imported.length===parsed.length-1?'Yes':'No'}</strong><span>Exact row count</span></div></div><p>The Racks en exceso section was replaced with the CSV rows in the same order. Duplicate Location + Part rows and decimal Qty values were preserved. Inventory matching was not required.</p>${warnings.length?`<div class="import-warnings">${warnings.map(w=>`<div>${esc(w)}</div>`).join('')}</div>`:'<p>Every CSV row was imported.</p>'}`;
        $('#rackImportDialog').showModal()
    }

    function openExcess(index = null) {
        editingExcessIndex = index;
        fillExcessLists();
        $('#excessForm').reset();
        if (index === null) {
            $('#excessQty').value = '0';
            $('#excessPartInfo').textContent = 'Select a part number from the inventory database.'
        } else {
            const r = excess[index];
            $('#excessLocation').value = r.location;
            $('#excessPart').value = r.part;
            $('#excessQty').value = r.qty;
            updateExcessPartInfo()
        }
        $('#excessDialog').showModal()
    }

    function updateExcessPartInfo() {
        const s = schema(),
            part = inventoryPart($('#excessPart').value);
        $('#excessPartInfo').innerHTML = part ? `<strong>${esc(part[s.part])}</strong><br>Inventory location: ${esc(part[s.location]??'')}` : 'Part number is not in the inventory database, but it can still be saved as an excess entry.'
    }

    function parseCSV(text) {
        const rows = [];
        let row = [],
            cell = '',
            quoted = false;
        for (let i = 0; i < text.length; i++) {
            const ch = text[i];
            if (ch === '"') {
                if (quoted && text[i + 1] === '"') {
                    cell += '"';
                    i++
                } else quoted = !quoted
            } else if (ch === ',' && !quoted) {
                row.push(cell);
                cell = ''
            } else if ((ch === '\n' || ch === '\r') && !quoted) {
                if (ch === '\r' && text[i + 1] === '\n') i++;
                row.push(cell);
                cell = '';
                if (row.some(v => v !== '')) rows.push(row);
                row = []
            } else cell += ch
        }
        row.push(cell);
        if (row.some(v => v !== '')) rows.push(row);
        return rows
    }

    function normalizeHeader(v) {
        return String(v ?? '').replace(/^\ufeff/, '').trim().toLowerCase().replace(/[^a-z0-9]/g, '')
    }
    async function importRackCSV(file) {
        const parsed = parseCSV((await file.text()).replace(/^\ufeff/, ''));
        if (parsed.length < 2) {
            alert('The CSV is empty or has no data rows.');
            return
        }
        const headers = parsed[0].map(normalizeHeader),
            rackIndex = headers.findIndex(h => ['rack', 'localizacion', 'location'].includes(h)),
            itemIndex = headers.findIndex(h => ['item', 'numerodeparte', 'partnumber', 'part'].includes(h)),
            amountIndex = headers.findIndex(h => ['amount', 'qty', 'quantity', 'cajas', 'boxes'].includes(h));
        if (rackIndex < 0 || itemIndex < 0 || amountIndex < 0) {
            alert('CSV must contain Rack, Item, and Amount columns.');
            return
        }
        const available = new Map(sourceRows().map(r => [rowKey(r.location.toUpperCase(), r.part.toUpperCase()), r])),
            warnings = [];
        let matched = 0,
            unmatched = 0,
            invalid = 0,
            duplicates = 0;
        const seen = new Set();
        parsed.slice(1).forEach((row, n) => {
            const location = String(row[rackIndex] ?? '').trim().toUpperCase(),
                part = String(row[itemIndex] ?? '').trim().toUpperCase(),
                raw = String(row[amountIndex] ?? '').trim(),
                amount = Number(raw),
                lookup = rowKey(location, part);
            if (!location && !part && !raw) return;
            if (!Number.isFinite(amount) || amount < 0) {
                invalid++;
                warnings.push(`Row ${n+2}: invalid Amount “${raw}”`);
                return
            }
            const source = available.get(lookup);
            if (!source) {
                unmatched++;
                warnings.push(`Row ${n+2}: ${location} / ${part} not found in inventory`);
                return
            }
            if (seen.has(lookup)) duplicates++;
            seen.add(lookup);
            values[rowKey(source.location, source.part)] = values[rowKey(source.location, source.part)] || {
                boxes: '',
                extra: ''
            };
            values[rowKey(source.location, source.part)].boxes = String(Math.floor(amount));
            matched++
        });
        save();
        render();
        const report = $('#rackImportReport');
        report.innerHTML = `<div class="import-summary"><div><strong>${matched}</strong><span>Matched</span></div><div><strong>${unmatched}</strong><span>Not found</span></div><div><strong>${invalid}</strong><span>Invalid</span></div><div><strong>${duplicates}</strong><span>Duplicates</span></div></div><p>Imported Amount into Cajas. Qty was recalculated as Standard Pack × Cajas + Extra.</p>${warnings.length?`<div class="import-warnings">${warnings.slice(0,100).map(w=>`<div>${esc(w)}</div>`).join('')}</div>`:'<p>All rows matched the inventory database.</p>'}`;
        $('#rackImportDialog').showModal()
    }

    function exportCSV() {
        const rows = [
            ['Localizacion', 'Numero De Parte', 'Standard Pack', 'Cajas', 'Extra', 'Qty']
        ];
        sourceRows().forEach(r => {
            const v = quantities(r);
            rows.push([r.location, r.part, r.pack, v.boxes, v.extra, v.qty])
        });
        const text = '\ufeff' + rows.map(row => row.map(v => {
                v = String(v ?? '');
                return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v
            }).join(',')).join('\r\n'),
            a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([text], {
            type: 'text/csv;charset=utf-8'
        }));
        a.download = 'warehouse-racks.csv';
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000)
    }
    document.querySelectorAll('.tab-btn').forEach(button => button.onclick = () => {
        document.querySelectorAll('.tab-btn,.app-view').forEach(x => x.classList.remove('active'));
        button.classList.add('active');
        $('#' + button.dataset.view).classList.add('active');
        if (button.dataset.view === 'rackView') render()
    });
    $('#rackBody').addEventListener('input', e => {
        if (e.target.matches('.rack-input')) update(e.target)
    });
    $('#rackBody').addEventListener('keydown', e => {
        if (!e.target.matches('.rack-input') || e.key !== 'Enter') return;
        e.preventDefault();
        update(e.target);
        const inputs = [...$('#rackBody').querySelectorAll('.rack-input')],
            i = inputs.indexOf(e.target);
        inputs[i + 1]?.focus();
        inputs[i + 1]?.select()
    });
    $('#rackSearch').oninput = render;
    $('#rackCsvInput').onchange = async e => {
        const file = e.target.files[0];
        if (file) await importRackCSV(file);
        e.target.value = ''
    };
    $('#rackExport').onclick = exportCSV;
    $('#rackClear').onclick = () => {
        if (confirm('Clear every value entered in Cajas and Extra?')) {
            values = {};
            save();
            render()
        }
    };
    $('#excessCsvInput').onchange = async e => {
        const file = e.target.files[0];
        if (file) await importExcessCSV(file);
        e.target.value = ''
    };
    $('#clearExcessBtn').onclick = () => {
        if (!excess.length) return;
        if (confirm(`Clear all ${excess.length} Racks en exceso entries? This cannot be undone.`)) {
            excess = [];
            saveExcess()
        }
    };
    $('#addExcessBtn').onclick = () => openExcess();
    $('#excessPart').oninput = updateExcessPartInfo;
    $('#excessForm').onsubmit = e => {
        e.preventDefault();
        const location = $('#excessLocation').value.trim().toUpperCase(),
            part = $('#excessPart').value.trim(),
            qtyRaw = $('#excessQty').value.trim(),
            qtyNumber = Number(qtyRaw),
            qty = qtyRaw === '' || !Number.isFinite(qtyNumber) ? '0' : qtyRaw;
        if (!location || !part) {
            alert('Enter both Localizacion and Numero De Parte.');
            return
        }
        const record = {
            id: editingExcessIndex === null ? (crypto.randomUUID?.() || String(Date.now())) : excess[editingExcessIndex].id,
            location,
            part,
            qty,
            createdAt: editingExcessIndex === null ? new Date().toISOString() : excess[editingExcessIndex].createdAt,
            updatedAt: new Date().toISOString(),
            source: editingExcessIndex === null ? 'Manual' : excess[editingExcessIndex].source
        };
        if (editingExcessIndex === null) excess.unshift(record);
        else excess[editingExcessIndex] = record;
        saveExcess();
        editingExcessIndex = null;
        $('#excessDialog').close()
    };
    $('#excessBody').onclick = e => {
        if (e.target.dataset.excessEdit !== undefined) {
            openExcess(+e.target.dataset.excessEdit);
            return
        }
        if (e.target.dataset.excessDelete !== undefined && confirm('Delete this excess rack entry?')) {
            excess.splice(+e.target.dataset.excessDelete, 1);
            saveExcess()
        }
    };
    document.addEventListener('click', e => {
        const btn = e.target.closest('.dialog-close');
        if (!btn) return;
        const dialog = btn.closest('dialog');
        if (dialog?.open) {
            if (dialog.id === 'excessDialog') editingExcessIndex = null;
            dialog.close()
        }
    });
    $('#otherCsvInput').onchange = async e => {
        const file = e.target.files[0];
        if (file) await importOtherCSV(file);
        e.target.value = ''
    };
    $('#clearOtherBtn').onclick = () => {
        if (otherEntries.length && confirm(`Clear all ${otherEntries.length} Bodpatio y otras localizaciones entries?`)) {
            otherEntries = [];
            saveOther()
        }
    };
    $('#addOtherBtn').onclick = () => openOther();
    $('#otherForm').onsubmit = e => {
        e.preventDefault();
        const location = $('#otherLocation').value.trim(),
            part = $('#otherPart').value.trim(),
            qty = $('#otherQty').value.trim();
        if (!location || !part || qty === '' || !Number.isFinite(Number(qty))) return alert('Enter Localizacion, Numero De Parte, and a valid Qty.');
        const record = {
            id: editingOtherIndex === null ? (crypto.randomUUID?.() || String(Date.now())) : otherEntries[editingOtherIndex].id,
            location,
            part,
            qty,
            createdAt: editingOtherIndex === null ? new Date().toISOString() : otherEntries[editingOtherIndex].createdAt,
            updatedAt: new Date().toISOString()
        };
        if (editingOtherIndex === null) otherEntries.unshift(record);
        else otherEntries[editingOtherIndex] = record;
        editingOtherIndex = null;
        saveOther();
        $('#otherDialog').close()
    };
    $('#otherBody').onclick = e => {
        if (e.target.dataset.otherEdit !== undefined) {
            openOther(+e.target.dataset.otherEdit);
            return
        }
        if (e.target.dataset.otherDelete !== undefined && confirm('Delete this entry?')) {
            otherEntries.splice(+e.target.dataset.otherDelete, 1);
            saveOther()
        }
    };
    document.querySelectorAll('.other-dialog-close').forEach(b => b.onclick = () => {
        editingOtherIndex = null;
        $('#otherDialog').close()
    });
    window.addEventListener('storage', e => {
        if (e.key === KEY || e.key === EXCESS_KEY || e.key === OTHER_KEY || e.key === OTHER_KEY + '.backup') load();
        if (e.key === 'inventory.master.v1') render()
    });
    window.addEventListener('inventory-db-updated', render);
    load();
})();


/* ===== ui-optimizer.js ===== */
(() => {
    'use strict';
    const $ = s => document.querySelector(s),
        esc = s => String(s ?? '').replace(/[&<>"']/g, m => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#39;'
        } [m]));
    let confirmAction = null;
    const important = /numero\s*de\s*parte|part\s*number|^item$|item\s*number|description|descripci[oó]n|location|localizaci[oó]n|^qty$|quantity|fisico|sistema$|sistema\s*prod|standard\s*pack|^pack$|costo|^cost$|^dif$|difference|ganancia|perdida|gain|loss|qoh\s*(fisico|prod)|^daily$|daily\s*turno|linea|^line$/i;

    function headers(table) {
        const row = table.querySelector('thead tr.inventory-column-row') || table.querySelector('thead tr:last-child');
        return row ? [...row.querySelectorAll('th')].map(th => (th.querySelector('button')?.childNodes[0]?.textContent || th.textContent).replace(/[↕▲▼]/g, '').trim()) : []
    }

    function partIndex(h) {
        return h.findIndex(x => /numero\s*de\s*parte|part\s*number|^item$|item\s*number/i.test(x))
    }

    function isInventoryTable(table) {
        return !!table.closest('#inventoryReportView')
    }

    function enhance(root = document) {
        root.querySelectorAll('#inventoryReportView table').forEach(table => {
            const h = headers(table),
                pi = partIndex(h);
            if (pi < 0) return;
            table.querySelectorAll('tbody tr').forEach(tr => {
                const td = tr.children[pi];
                if (td && td.textContent.trim()) {
                    td.classList.add('part-link');
                    td.tabIndex = 0;
                    td.setAttribute('role', 'button')
                }
            })
        })
    }

    function openDetails(td) {
        const gainHeader = document.querySelector('#rowDetailsGainLoss');
        if (gainHeader) {
            gainHeader.hidden = true;
            const gainValue = gainHeader.querySelector('strong');
            if (gainValue) gainValue.textContent = ''
        }
        const tr = td.closest('tr'),
            table = td.closest('table'),
            isMainInventory = document.querySelector('.inventory-report-tab.active')?.dataset.reportDb === 'Main',
            h = headers(table),
            cells = [...tr.children],
            v = cells.map(c => c.querySelector('input,select,textarea')?.value ?? c.textContent.trim()),
            pi = partIndex(h);
        document.querySelectorAll('#inventoryReportView tr.row-current').forEach(x => x.classList.remove('row-current'));
        tr.classList.add('row-current');
        $('#rowDetailsTitle').textContent = pi >= 0 ? v[pi] : 'Part details';
        $('#rowDetailsSubtitle').textContent = 'Important inventory information';
        const selected = h.map((name, i) => ({
            name,
            value: v[i] ?? '',
            i,
            key: name.toLowerCase()
        })).filter(x => x.name && important.test(x.name) && !/actions?|^status$/i.test(x.name));
        const topOrder = [/location|localizaci[oó]n/i, /numero\s*de\s*parte|part\s*number|^item$|item\s*number/i, /description|descripci[oó]n/i, /costo|^cost$/i, /standard\s*pack|^pack$/i],
            top = [];
        topOrder.forEach(re => {
            const found = selected.find(x => re.test(x.name) && !top.includes(x));
            if (found) top.push(found)
        });
        const bottom = selected.filter(x => !top.includes(x));
        const item = (x, cls = '') => {
            if (cls === 'difference-group') {
                const raw = String(x.value ?? '').trim(),
                    negativeByParens = /^\(.*\)$/.test(raw),
                    n = Number(raw.replace(/[($,)]/g, ''));
                cls += (negativeByParens || Number.isFinite(n) && n < 0) ? ' difference-negative' : ' difference-positive'
            }
            return `<div class="inventory-summary-item ${cls}"><span>${esc(x.name)}</span><strong>${esc(x.value)}</strong></div>`
        };
        const findOne = re => selected.find(x => re.test(x.name)),
            itemInfo = [findOne(/linea|^line$/i), findOne(/location|localizaci[oó]n/i), findOne(/numero\s*de\s*parte|part\s*number|^item$|item\s*number/i), findOne(/ganancia|perdida|gain|loss/i), findOne(/description|descripci[oó]n/i), findOne(/costo|^cost$/i), findOne(/standard\s*pack|^pack$/i)].filter((x, i, a) => x && !a.slice(0, i).includes(x)),
            warehouseInfo = [findOne(/fisico/i), findOne(/^sistema$/i), findOne(/^(dif|difference)$/i), findOne(/qoh\s*fisico/i)].filter(Boolean),
            productionInfo = [findOne(/sistema\s*prod/i), findOne(/qoh\s*prod/i), findOne(/^daily$/i), findOne(/daily\s*turno/i)].filter(Boolean),
            used = new Set([...itemInfo, ...warehouseInfo, ...productionInfo]),
            remaining = selected.filter(x => !used.has(x) && !/^status$/i.test(x.name));
        if (!isMainInventory) {
            $('#rowDetailsGrid').className = 'inventory-summary-grid';
            $('#rowDetailsGrid').innerHTML = selected.map(x => item(x, /numero\s*de\s*parte|part\s*number|^item$|item\s*number/i.test(x.name) ? 'part' : /location|localizaci[oó]n/i.test(x.name) ? 'location' : /qty|quantity|fisico|sistema/i.test(x.name) ? 'qty' : '')).join('');
            $('#rowDetailsDialog').showModal();
            return
        }
        $('#rowDetailsGrid').className = 'inventory-info-layout grouped-info-layout';
        $('#rowDetailsGrid').innerHTML = `<section class="inventory-info-group item-info-group"><div class="inventory-info-section-title">Item information</div><div class="inventory-info-group-grid">${itemInfo.map(x=>item(x,/numero\s*de\s*parte|part\s*number|^item$|item\s*number/i.test(x.name)?'part':/ganancia|perdida|gain|loss/i.test(x.name)?'gain-loss-item':/description|descripci[oó]n/i.test(x.name)?'description':/costo|^cost$/i.test(x.name)?'cost':/standard\s*pack|^pack$/i.test(x.name)?'pack':'')).join('')}</div></section><div class="inventory-group-separator" role="separator"></div><section class="inventory-info-group warehouse-info-group"><div class="inventory-info-section-title">Warehouse information</div><div class="inventory-info-group-grid warehouse-group-grid">${warehouseInfo.map(x=>item(x,/^(dif|difference)$/i.test(x.name)?'difference-group':/qoh\s*fisico/i.test(x.name)?'qoh-physical-group':/fisico/i.test(x.name)?'physical-group':'system-group')).join('')}</div></section><div class="inventory-group-separator production-separator" role="separator"></div><section class="inventory-info-group production-info-group"><div class="inventory-info-section-title">Production information</div><div class="inventory-info-group-grid production-group-grid">${productionInfo.map(x=>item(x,/sistema\s*prod/i.test(x.name)?'production-group':/qoh\s*prod/i.test(x.name)?'production-qoh-group':/^daily$/i.test(x.name)?'production-daily-group':'production-shift-group')).join('')}</div></section>${remaining.length?`<section class="inventory-info-group supporting-info-group"><div class="inventory-info-section-title">Supporting information</div><div class="inventory-info-group-grid">${remaining.map(x=>item(x,'other-group')).join('')}</div></section>`:''}`;
        $('#rowDetailsDialog').showModal()
    }

    function ask(title, message, action) {
        confirmAction = action;
        $('#confirmActionTitle').textContent = title;
        $('#confirmActionMessage').textContent = message;
        $('#confirmActionDialog').showModal()
    }

    function clear(id) {
        if (id === 'clearMainDatabaseBtn') {
            let current = null;
            try {
                current = JSON.parse(localStorage.getItem('inventory.master.v1') || 'null')
            } catch {}
            if (current?.headers) {
                let backups = [];
                try {
                    backups = JSON.parse(localStorage.getItem('inventory.backups.v1')) || []
                } catch {}
                const signature = JSON.stringify(current);
                backups.unshift({
                    at: new Date().toISOString(),
                    reason: 'Before clearing Main database',
                    signature,
                    data: current
                });
                localStorage.setItem('inventory.backups.v1', JSON.stringify(backups.slice(0, 10)));
                localStorage.setItem('inventory.master.v1', JSON.stringify({
                    headers: current.headers,
                    records: [],
                    updatedAt: new Date().toISOString()
                }));
                sessionStorage.setItem('inventory.ui.navigation.v1', JSON.stringify({
                    topView: 'inventoryView',
                    databaseView: 'mainDatabaseView'
                }))
            }
        } else if (id === 'rackClear') {
            localStorage.setItem('warehouse.racks.v3', '{}')
        } else if (id === 'clearExcessBtn') {
            localStorage.setItem('warehouse.racks.excess.v1', '[]');
            localStorage.setItem('warehouse.racks.excess.v1.backup', '[]')
        } else if (id === 'clearOtherBtn') {
            localStorage.setItem('warehouse.racks.other.v1', '[]');
            localStorage.setItem('warehouse.racks.other.v1.backup', '[]')
        } else if (id === 'warehouseClearBtn') localStorage.removeItem('warehouse.system.csv.v1');
        location.reload()
    }
    document.addEventListener('click', e => {
        const tr = e.target.closest('#inventoryReportView tbody tr');
        if (tr) {
            document.querySelectorAll('#inventoryReportView tr.row-current').forEach(x => x.classList.remove('row-current'));
            tr.classList.add('row-current')
        }
        const td = e.target.closest('#inventoryReportView td.part-link');
        if (td) {
            e.preventDefault();
            openDetails(td);
            return
        }
        const button = e.target.closest('button,.button');
        if (!button) return;
        const id = button.id;
        if (['clearMainDatabaseBtn', 'rackClear', 'clearExcessBtn', 'clearOtherBtn', 'warehouseClearBtn'].includes(id)) {
            e.preventDefault();
            e.stopImmediatePropagation();
            const names = {
                    clearMainDatabaseBtn: 'Main database',
                    rackClear: 'Rack quantities',
                    clearExcessBtn: 'Racks en exceso',
                    clearOtherBtn: 'Bodpatio y otras localizaciones',
                    warehouseClearBtn: 'Warehouse CSV'
                },
                message = id === 'clearMainDatabaseBtn' ? 'Se eliminarán todos los registros de la base de datos principal. Se conservarán los encabezados de columna y, previamente, se creará una instantánea de recuperación.' : 'Todas las entradas guardadas en ' + names[id] + ' será eliminado. Esto no se puede deshacer.';
            ask(`Clear ${names[id]}?`, message, () => clear(id));
            return
        }
        if (button.classList.contains('secondary-clear')) {
            e.preventDefault();
            e.stopImmediatePropagation();
            const name = button.closest('[data-db]')?.dataset.db,
                key = name === 'hilos' ? 'inventory.hilos.v1' : 'inventory.piel.v1';
            ask(`Clear ${name} database?`, `Every record in the ${name} database will be removed. This cannot be undone.`, () => {
                const data = JSON.parse(localStorage.getItem(key) || '{}');
                data.records = [];
                localStorage.setItem(key, JSON.stringify(data));
                location.reload()
            })
        }
    }, true);
    document.addEventListener('keydown', e => {
        const td = e.target.closest?.('#inventoryReportView td.part-link');
        if (td && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            openDetails(td)
        }
    });
    document.querySelectorAll('.row-details-close').forEach(b => b.onclick = () => $('#rowDetailsDialog').close());
    document.querySelectorAll('.confirm-action-cancel').forEach(b => b.onclick = () => {
        confirmAction = null;
        $('#confirmActionDialog').close()
    });
    $('#confirmActionAccept').onclick = () => {
        const a = confirmAction;
        confirmAction = null;
        $('#confirmActionDialog').close();
        a?.()
    };
    new MutationObserver(m => {
        if (m.some(x => x.addedNodes.length)) requestAnimationFrame(() => enhance())
    }).observe(document.body, {
        subtree: true,
        childList: true
    });
    enhance();
})();


/* ===== navigation-state module ===== */
(() => {
    'use strict';
    const KEY = 'inventory.ui.navigation.v1';

    function state() {
        try {
            return JSON.parse(sessionStorage.getItem(KEY)) || {}
        } catch {
            return {}
        }
    }

    function save(patch) {
        sessionStorage.setItem(KEY, JSON.stringify({
            ...state(),
            ...patch
        }))
    }

    function activate(selector, active) {
        const target = document.querySelector(selector);
        if (!target) return false;
        document.querySelectorAll(selector.includes('database-tab') ? '.database-tab' : selector.includes('inventory-report-tab') ? '.inventory-report-tab' : '.tab-btn').forEach(x => x.classList.remove('active'));
        target.classList.add('active');
        if (target.matches('.tab-btn')) {
            document.querySelectorAll('.app-view').forEach(x => x.classList.remove('active'));
            document.querySelector('#' + target.dataset.view)?.classList.add('active')
        } else if (target.matches('.database-tab')) {
            document.querySelectorAll('.database-view').forEach(x => x.classList.remove('active'));
            document.querySelector('#' + target.dataset.dbView)?.classList.add('active')
        }
        target.click();
        return true
    }
    document.addEventListener('click', e => {
        const top = e.target.closest('.tab-btn');
        if (top) save({
            topView: top.dataset.view
        });
        const db = e.target.closest('.database-tab');
        if (db) save({
            databaseView: db.dataset.dbView
        });
        const report = e.target.closest('.inventory-report-tab');
        if (report) save({
            reportDb: report.dataset.reportDb
        })
    }, true);
    window.addEventListener('beforeunload', () => {
        const top = document.querySelector('.tab-btn.active'),
            db = document.querySelector('.database-tab.active'),
            report = document.querySelector('.inventory-report-tab.active');
        save({
            topView: top?.dataset.view,
            databaseView: db?.dataset.dbView,
            reportDb: report?.dataset.reportDb
        })
    });

    function restore() {
        const s = state();
        if (s.topView) activate(`.tab-btn[data-view="${CSS.escape(s.topView)}"]`);
        if (s.topView === 'inventoryView' && s.databaseView) activate(`.database-tab[data-db-view="${CSS.escape(s.databaseView)}"]`);
        if (s.topView === 'inventoryReportView' && s.reportDb) activate(`.inventory-report-tab[data-report-db="${CSS.escape(s.reportDb)}"]`)
    }
    requestAnimationFrame(() => requestAnimationFrame(restore));
})();


/* ===== active-tab-title module ===== */
(() => {
    'use strict';
    const names = {
        rackView: 'Rack Entry',
        inventoryReportView: 'Inventory Counts',
        transferView: 'Transfer Workflow',
        warehouseCsvView: '3.6.24.20',
        inventoryView: 'Inventory Database'
    };

    function update(button) {
        const view = button?.dataset.view;
        if (!view) return;
        document.body.dataset.activeView = view;
        document.title = `${names[view]||'Inventory'} | Inventory Management`;
        const heading = document.querySelector('header h1');
        if (heading) heading.textContent = names[view] || 'Inventory Management'
    }
    document.addEventListener('click', e => {
        const b = e.target.closest('.tab-btn[data-view]');
        if (b) update(b)
    }, true);
    requestAnimationFrame(() => update(document.querySelector('.tab-btn.active[data-view]')));
})();


/* ===== warehouse raw-text paste module ===== */
(() => {
    'use strict';
    const DATA_KEY = 'warehouse.system.csv.v1';
    let candidate = null;
    const $ = s => document.querySelector(s);
    const columns = [
        ['Site', 0, 9],
        ['Location', 9, 18],
        ['Item Number', 18, 37],
        ['Lot/Serial', 37, 48],
        ['Reference', 48, 58],
        ['UM', 58, 62],
        ['Qty On Hand', 62, 74],
        ['Unit Cost', 74, 86],
        ['Extended Cost', 86, 102],
        ['Created', 102, 111],
        ['Status', 111, 120],
        ['Available', 120, 124],
        ['Nettable', 124, 128],
        ['Issued', 128, 132]
    ];

    function fixedRows(text) {
        const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n'),
            headerIndex = lines.findIndex(x => x.includes('Site') && x.includes('Location') && x.includes('Item Number') && x.includes('Qty On Hand'));
        if (headerIndex < 0) throw Error('The Site / Location / Item Number header was not found.');
        const rows = [],
            data = [];
        for (let i = 0; i < lines.length; i++) {
            const line = lines[i];
            if (i <= headerIndex + 1) {
                rows.push([]);
                continue
            }
            if (!line.trim() || /^[- ]+$/.test(line) || /^Page:\s+/i.test(line) || line.includes('Inventory Detail by Location') || line.includes('Qty On Hand') || line.includes('[This Output has been Truncated]')) {
                rows.push([]);
                continue
            }
            const values = columns.map(([, a, b]) => line.slice(a, b).trimEnd().trimStart());
            if (!values[0] || !values[2]) {
                rows.push([]);
                continue
            }
            rows.push(values);
            data.push({
                rowNumber: i + 1,
                values
            })
        }
        if (!data.length) throw Error('No inventory rows could be converted.');
        return {
            name: 'Pasted 3.6.24.20.txt',
            size: new Blob([text]).size,
            lastModified: Date.now(),
            importedAt: new Date().toISOString(),
            rawText: text,
            rows,
            headerIndex,
            header: columns.map(x => x[0]),
            data
        }
    }

    function show(kind, msg) {
        const el = $('#warehousePasteStatus');
        el.className = `warehouse-paste-status ${kind||''}`;
        el.textContent = msg
    }

    function preview() {
        try {
            candidate = fixedRows($('#warehouseRawPaste').value);
            $('#warehouseApplyPaste').disabled = false;
            show('ready', `${candidate.data.length.toLocaleString()} inventory rows converted into ${candidate.header.length} columns. Review the main preview after selecting Use converted data.`)
        } catch (err) {
            candidate = null;
            $('#warehouseApplyPaste').disabled = true;
            show('error', err.message)
        }
    }
    $('#warehousePasteBtn').onclick = () => {
        $('#warehouseRawPaste').value = '';
        candidate = null;
        $('#warehouseApplyPaste').disabled = true;
        show('', 'Waiting for raw text.');
        $('#warehousePasteDialog').showModal();
        setTimeout(() => $('#warehouseRawPaste').focus(), 50)
    };
    document.querySelectorAll('.warehouse-paste-close').forEach(b => b.onclick = () => $('#warehousePasteDialog').close());
    $('#warehousePreviewPaste').onclick = preview;
    $('#warehouseApplyPaste').onclick = () => {
        if (!candidate) return;
        const payload = {
            ...candidate
        };
        try {
            localStorage.setItem(DATA_KEY, JSON.stringify(payload))
        } catch {
            payload.rawText = '';
            localStorage.setItem(DATA_KEY, JSON.stringify(payload))
        }
        $('#warehousePasteDialog').close();
        window.dispatchEvent(new StorageEvent('storage', {
            key: DATA_KEY,
            newValue: JSON.stringify(payload)
        }));
        window.dispatchEvent(new CustomEvent('warehouse-data-updated'));
        location.reload()
    };
})();


/* ===== database raw-paste module ===== */
(() => {
    'use strict';
    const STORAGE = {
        main: 'inventory.master.v1',
        hilos: 'inventory.hilos.v1',
        piel: 'inventory.piel.v1'
    };
    let target = null,
        candidate = null;
    const $ = s => document.querySelector(s),
        esc = s => String(s ?? '').replace(/[&<>"']/g, m => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#39;'
        } [m]));

    function parseDelimited(text, delimiter) {
        const rows = [];
        let row = [],
            cell = '',
            quote = false;
        for (let i = 0; i < text.length; i++) {
            const ch = text[i];
            if (ch === '"') {
                if (quote && text[i + 1] === '"') {
                    cell += '"';
                    i++
                } else quote = !quote
            } else if (ch === delimiter && !quote) {
                row.push(cell);
                cell = ''
            } else if ((ch === '\n' || ch === '\r') && !quote) {
                if (ch === '\r' && text[i + 1] === '\n') i++;
                row.push(cell);
                cell = '';
                if (row.some(v => v !== '')) rows.push(row);
                row = []
            } else cell += ch
        }
        row.push(cell);
        if (row.some(v => v !== '')) rows.push(row);
        return rows
    }

    function parse(text) {
        text = String(text ?? '').replace(/^\ufeff/, '');
        const first = text.split(/\r?\n/).find(x => x.trim()) || '',
            delimiter = first.includes('\t') ? '\t' : ',';
        const rows = parseDelimited(text, delimiter);
        if (rows.length < 2) throw Error('Paste a heading row and at least one data row.');
        const headers = rows[0].map(x => x.trim());
        if (!headers.some(Boolean)) throw Error('No column headings were found.');
        const records = rows.slice(1).map(row => Object.fromEntries(headers.map((h, i) => [h, row[i] ?? ''])));
        return {
            headers,
            records,
            delimiter: delimiter === '\t' ? 'Tab' : 'Comma'
        }
    }

    function status(kind, msg) {
        const e = $('#databasePasteStatus');
        e.className = `warehouse-paste-status ${kind||''}`;
        e.textContent = msg
    }

    function preview() {
        try {
            candidate = parse($('#databaseRawPaste').value);
            $('#databaseApplyPaste').disabled = false;
            status('ready', `${candidate.records.length.toLocaleString()} rows and ${candidate.headers.length} columns detected using ${candidate.delimiter}-delimited data.`);
            $('#databasePasteHead').innerHTML = '<tr>' + candidate.headers.map(h => `<th>${esc(h)}</th>`).join('') + '</tr>';
            $('#databasePasteBody').innerHTML = candidate.records.slice(0, 8).map(r => '<tr>' + candidate.headers.map(h => `<td>${esc(r[h])}</td>`).join('') + '</tr>').join('')
        } catch (err) {
            candidate = null;
            $('#databaseApplyPaste').disabled = true;
            $('#databasePasteHead').innerHTML = '';
            $('#databasePasteBody').innerHTML = '';
            status('error', err.message)
        }
    }

    function open(name) {
        target = name;
        candidate = null;
        $('#databasePasteTitle').textContent = `Paste ${name==='main'?'Main':name[0].toUpperCase()+name.slice(1)} database data`;
        $('#databaseRawPaste').value = '';
        $('#databaseApplyPaste').disabled = true;
        $('#databasePasteHead').innerHTML = '';
        $('#databasePasteBody').innerHTML = '';
        status('', 'Waiting for data.');
        $('#databasePasteDialog').showModal();
        setTimeout(() => $('#databaseRawPaste').focus(), 50)
    }
    $('#mainPasteBtn').onclick = () => open('main');
    document.querySelectorAll('.secondary-db').forEach(panel => panel.querySelector('.secondary-paste').onclick = () => open(panel.dataset.db));
    document.querySelectorAll('.database-paste-close').forEach(b => b.onclick = () => $('#databasePasteDialog').close());
    $('#databasePreviewPaste').onclick = preview;
    $('#databaseApplyPaste').onclick = () => {
        if (!candidate || !target) return;
        const value = {
            headers: candidate.headers,
            records: candidate.records,
            updatedAt: new Date().toISOString()
        };
        localStorage.setItem(STORAGE[target], JSON.stringify(value));
        $('#databasePasteDialog').close();
        window.dispatchEvent(new StorageEvent('storage', {
            key: STORAGE[target],
            newValue: JSON.stringify(value)
        }));
        window.dispatchEvent(new CustomEvent('inventory-db-updated'));
        location.reload()
    };
})();


/* ===== row-details layout refinement ===== */
(() => {
    'use strict';
    const dialog = document.querySelector('#rowDetailsDialog'),
        grid = document.querySelector('#rowDetailsGrid'),
        box = document.querySelector('#rowDetailsGainLoss');
    if (!dialog || !grid || !box) return;
    const norm = s => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

    function refine() {
        const main = document.querySelector('.inventory-report-tab.active')?.dataset.reportDb === 'Main';
        if (!main) {
            box.hidden = true;
            return
        }
        const cards = [...grid.querySelectorAll('.inventory-summary-item')],
            byLabel = re => cards.find(c => re.test(norm(c.querySelector('span')?.textContent))),
            gain = byLabel(/ganancia|perdida|gain|loss/);
        if (gain) {
            const value = gain.querySelector('strong')?.textContent?.trim() || gain.textContent.trim();
            box.querySelector('strong').textContent = value;
            box.hidden = false;
            gain.remove()
        } else if (!box.querySelector('strong').textContent.trim()) box.hidden = true;
        const itemSection = grid.querySelector('.item-info-group .inventory-info-group-grid');
        if (itemSection) {
            [...itemSection.children].forEach(c => {
                c.classList.remove('part', 'description', 'cost', 'pack', 'location', 'gain-loss-item');
                c.classList.add('uniform-item-card')
            })
        }
    }
    const observer = new MutationObserver(() => queueMicrotask(refine));
    observer.observe(grid, {
        childList: true,
        subtree: true
    });
    dialog.addEventListener('close', () => {
        box.hidden = true
    });
})();


/* ===== Main Inventory clipboard transfer module ===== */
(() => {
    'use strict';
    const negativeBtn = document.querySelector('#copyNegativeInventoryBtn'),
        transferBtn = document.querySelector('#copyTransferableInventoryBtn'),
        body = document.querySelector('#inventoryReportBody');
    if (!negativeBtn || !transferBtn || !body) return;
    const parseNumber = value => {
            let text = String(value ?? '').trim(),
                negative = /^\(.*\)$/.test(text);
            text = text.replace(/[,$()\s]/g, '');
            const n = Number(text);
            return Number.isFinite(n) ? (negative ? -n : n) : 0
        },
        clean = value => String(value ?? '').trim(),
        mainActive = () => document.querySelector('.inventory-report-tab.active')?.dataset.reportDb === 'Main';

    function visibleRows() {
        return [...body.querySelectorAll('tr')].filter(row => row.cells.length >= 14 && row.offsetParent !== null)
    }

    function setVisibility() {
        const visible = mainActive();
        negativeBtn.hidden = !visible;
        transferBtn.hidden = !visible
    }

    function showMessage(message, type = 'ok') {
        const toast = document.querySelector('#toast');
        if (!toast) return;
        toast.textContent = message;
        toast.style.background = type === 'error' ? '#991b1b' : '#101828';
        toast.classList.add('show');
        setTimeout(() => toast.classList.remove('show'), 2200)
    }
    async function copyText(text, message) {
        if (!text) {
            showMessage('No matching visible Main inventory rows.', 'error');
            return
        }
        try {
            await navigator.clipboard.writeText(text);
            showMessage(message)
        } catch {
            const area = document.createElement('textarea');
            area.value = text;
            area.style.position = 'fixed';
            area.style.opacity = '0';
            document.body.appendChild(area);
            area.select();
            const ok = document.execCommand('copy');
            area.remove();
            showMessage(ok ? message : 'Clipboard copy failed.', ok ? 'ok' : 'error')
        }
    }
    negativeBtn.onclick = async () => {
        const output = [];
        visibleRows().forEach(row => {
            const part = clean(row.cells[2]?.textContent),
                difference = parseNumber(row.cells[9]?.textContent);
            if (part && difference < 0) output.push(`${part}\t${Math.abs(difference)}`)
        });
        await copyText(output.join('\r\n'), `${output.length.toLocaleString()} negative inventory row(s) copied.`)
    };

    function transferUnits(pack, difference, production) {
        if (pack <= 0 || difference <= 0 || production <= 0) return 0;
        if (difference < pack && production >= difference) return Math.trunc(difference);
        const usablePacks = Math.max(0, Math.trunc((production - pack) / pack)),
            requiredPacks = Math.trunc(difference / pack);
        return Math.trunc(Math.min(usablePacks, requiredPacks) * pack)
    }
    transferBtn.onclick = async () => {
        const output = [];
        visibleRows().forEach(row => {
            const part = clean(row.cells[2]?.textContent),
                pack = parseNumber(row.cells[6]?.textContent),
                difference = parseNumber(row.cells[9]?.textContent),
                production = parseNumber(row.cells[13]?.textContent),
                qty = transferUnits(pack, difference, production);
            if (part && qty > 0) output.push(`${part}\t${qty}`)
        });
        await copyText(output.join('\r\n'), `${output.length.toLocaleString()} transferable inventory row(s) copied.`)
    };
    document.querySelectorAll('.inventory-report-tab').forEach(button => button.addEventListener('click', () => setTimeout(setVisibility, 0)));
    new MutationObserver(setVisibility).observe(document.querySelector('.inventory-report-tabs'), {
        subtree: true,
        attributes: true,
        attributeFilter: ['class']
    });
    setVisibility()
})();

/* ===== complete transfer.xlsm workflow module - direct VBA conversion ===== */
(() => {
    'use strict';
    const KEY = 'warehouse.transfer.vba.v1',
        fields = ['Localizacion', 'Numero De Parte', 'Serie', 'Referencia', 'Cantidad', 'Rack', 'Produccion'];
    let rows = [],
        output = [];
    const $ = s => document.querySelector(s),
        esc = s => String(s ?? '').replace(/[&<>"']/g, m => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#39;'
        } [m])),
        today = () => {
            const d = new Date();
            return `${String(d.getMonth()+1).padStart(2,'0')}/${String(d.getDate()).padStart(2,'0')}/${String(d.getFullYear()).slice(-2)}`
        };
    const workflows = {
        TRN: {
            screen: 'TRN',
            green: 'Quitar Serie',
            grey: 'Nuevo Localizacion',
            orange: 'Cambiar Serie',
            yellow: 'Racks'
        },
        TRL: {
            screen: 'TRL',
            green: 'Transfer'
        },
        PRODUCCION: {
            screen: '3.4.3',
            green: 'Transfer',
            grey: 'Regresar Material',
            orange: 'Exceso',
            yellow: 'Racks'
        },
        'VACIAR LOCALIZACION': {
            screen: '3.4.2',
            green: 'Transfer'
        }
    };
    const labels = {
        TRN: ['Numero De Parte:', '', 'Cantidad:', 'Serie:', 'Ref:', 'Localizacion:', '', '', 'Localizacion:', 'Informacion Correcta:', 'Imprimir De Labels:', 'Imprimir A Lables:'],
        TRL: ['Serie:', 'Localizacion:', ''],
        PRODUCCION: ['Numero De Parte:', 'Cantidad:', 'Fecha:', '', '', '', 'Site:', 'Localizacion:', 'Serie:', 'Referencia:', 'Site:', 'Localizacion:', 'Serie:', 'Referencia:', 'Esta Bien Info:', 'Imprimir De Labels:', 'Imprimir A Labels:'],
        'VACIAR LOCALIZACION': ['', '', '', '', '', '', '', '', '', 'Tran. De Site:', 'De Localizacion:', 'Tran. A Site:', 'To:', 'ABC Class:', 'To:', 'Comentarios:', 'Trans. If Dif. Status:', 'Trasn. If Zero:', '', 'SCREEN']
    };

    function mode() {
        return $('#transferMode').value
    }

    function persist() {
        localStorage.setItem(KEY, JSON.stringify({
            rows,
            mode: mode(),
            newLocation: $('#transferNewLocation').value,
            leatherLocation: $('#transferLeatherLocation').value,
            seriesValue: $('#transferSeriesValue').value,
            rack: $('#transferRackLocation').value
        }));
        summary()
    }

    function load() {
        try {
            const d = JSON.parse(localStorage.getItem(KEY)) || {};
            rows = d.rows || [];
            $('#transferMode').value = d.mode || 'TRN';
            $('#transferNewLocation').value = d.newLocation || '';
            $('#transferLeatherLocation').value = d.leatherLocation || '';
            $('#transferSeriesValue').value = d.seriesValue || '';
            $('#transferRackLocation').value = d.rack || ''
        } catch {
            rows = []
        }
        refresh()
    }

    function renderActions() {
        const w = workflows[mode()];
        $('#transferActions').innerHTML = ['green', 'grey', 'orange', 'yellow'].map(c => `<button class="transfer-action ${c}" style="background:${{green:'linear-gradient(135deg, #187943 0%, #20884b 55%, #299453 100%)',grey:'linear-gradient(135deg, #596679 0%, #657287 55%, #728096 100%)',orange:'linear-gradient(135deg, #c35416 0%, #d15f1b 55%, #dc6c25 100%)',yellow:'linear-gradient(135deg, #e2b80c 0%, #eec718 55%, #f5d32c 100%)'}[c]};color:${c==='yellow'?'#422006':'#fff'}" data-transfer-action="${c}" ${w[c]?'':'disabled'}><span>${c.toUpperCase()}</span><strong>${w[c]||'Opción no disponible'}</strong></button>`).join('');
        $('#transferOutputTitle').textContent = `${mode()} output`;
        $('#transferOutputHint').textContent = `Pantalla: ${w.screen}`;
        $('#transferScreenGuide').innerHTML = labels[mode()].map((x, i) => `${i+14}: ${esc(x||'(blank)')}`).join('\n')
    }

    function renderRows() {
        $('#transferInputBody').innerHTML = rows.map((r, i) => `<tr data-i="${i}">${fields.map(f=>`<td><input class="transfer-cell" data-f="${f}" ${f==='Cantidad'?'type="number" step="any"':''} value="${esc(r[f]??'')}"></td>`).join('')}<td><button class="danger" data-del="${i}">Delete</button></td></tr>`).join('') || '<tr><td colspan="8">No transfer rows.</td></tr>';
        summary()
    }

    function summary() {
        $('#transferInputSummary').textContent = `${rows.length} input rows`;
        $('#transferOutputSummary').textContent = `${output.length} output lines`
    }

    function renderOutput() {
        const fixed = new Set(['3900', 'yes', 'no', 'NO', 'SCREEN', ' ']);
        $('#transferOutput').innerHTML = output.map(v => `<li class="${v===''?'output-blank':fixed.has(String(v))?'output-fixed':'output-value'}">${esc(v||' ')}</li>`).join('');
        summary()
    }

    function refresh() {
        renderActions();
        renderRows();
        renderOutput();
        fillLocations()
    }

    function productionSequence(r, color) {
        const maps = {
            green: {
                from: 'Rack',
                to: 'Produccion',
                p26: '',
                p27: ''
            },
            grey: {
                from: 'Produccion',
                to: 'Rack',
                p26: '',
                p27: ' '
            },
            orange: {
                from: 'Rack',
                to: 'Localizacion',
                p26: today(),
                p27: ''
            },
            yellow: {
                from: 'Localizacion',
                to: 'Rack',
                p26: ' ',
                p27: ' '
            }
        };
        const m = maps[color];
        return [r['Numero De Parte'] ?? '', r.Cantidad ?? '', today(), '', '', '', '3900', r[m.from] ?? '', r.Serie ?? '', r.Referencia ?? '', '3900', r[m.to] ?? '', m.p26, m.p27, 'yes', 'no', 'no']
    }

    function trnSequence(r, color) {
        let series = r.Serie ?? '',
            destination = r.Localizacion ?? '',
            gap6 = '',
            gap7 = '';
        if (color === 'grey') {
            destination = $('#transferNewLocation').value.trim();
            if (!destination) throw Error('No se ingresó una localización.')
        }
        if (color === 'orange') {
            series = $('#transferSeriesValue').value.trim();
            if (!series) throw Error('No se ingresó una serie.');
            gap6 = series;
            series = r.Serie ?? '';
            gap7 = ' '
        }
        if (color === 'yellow') destination = r.Rack ?? '';
        const seq = [r['Numero De Parte'] ?? '', '', r.Cantidad ?? '', r.Serie ?? '', r.Referencia ?? '', r.Localizacion ?? '', '', '', destination, 'yes', 'no', color === 'yellow' ? ' ' : ''];
        if (color === 'orange') {
            seq[6] = gap6;
            seq[7] = gap7;
            seq[8] = r.Localizacion ?? ''
        }
        return seq
    }

    function trimAsClipboard(values) {
        let i = values.length - 1;
        while (i >= 0 && values[i] === '') i--;
        return values.slice(0, i + 1)
    }

    function generate(color) {
        const m = mode(),
            w = workflows[m];
        if (!w[color]) return alert('Opción no disponible.');
        if (!rows.length && m !== 'VACIAR LOCALIZACION') return alert('No hay información para transferir.');
        try {
            if (m === 'PRODUCCION') {
                output = productionSequence(rows[0], color);
                rows.splice(0, 1);
                persist();
                renderRows()
            } else if (m === 'TRN') {
                output = trimAsClipboard(rows.flatMap(r => trnSequence(r, color)))
            } else if (m === 'TRL') {
                const loc = $('#transferLeatherLocation').value.trim();
                if (!loc) throw Error('No se ingresó una localización.');
                output = trimAsClipboard(rows.flatMap(r => [r.Serie ?? '', `L${loc}`, '']))
            } else {
                const source = rows[0]?.Localizacion || $('#transferRackLocation').value.trim();
                if (!source) throw Error('Ingrese Localizacion.');
                output = ['', '', '', '', '', '', '', '', '', '3900', source, '3900', '', 'NO', 'NO', '', 'SCREEN', ''];
                rows.splice(0, 1);
                persist();
                renderRows()
            }
            renderOutput();
            copyOutput()
        } catch (e) {
            alert(e.message)
        }
    }

    function parse(text) {
        const lines = String(text).trim().split(/\r?\n/).filter(Boolean),
            d = lines[0]?.includes('\t') ? '\t' : ',';
        return lines.map(x => x.split(d).map(v => v.trim()))
    }

    function wh() {
        return window.WarehouseCSV?.getSelected?.() || null
    }

    function whAll() {
        const raw = window.WarehouseCSV?.getRaw?.();
        if (!raw) return wh();
        return {
            headers: (raw.header || []).map((v, i) => v || `Column ${i+1}`),
            rows: (raw.data || []).map(x => x.values.slice())
        }
    }

    function idx(d) {
        return Object.fromEntries(d.headers.map((h, i) => [String(h).trim().toLowerCase(), i]))
    }

    function findWarehouse(part, location) {
        const d = wh();
        if (!d) return null;
        const x = idx(d),
            pi = x['item number'] ?? x.item,
            li = x.location;
        if (pi === undefined) return null;
        return d.rows.find(r => String(r[pi] ?? '').trim().toUpperCase() === String(part).trim().toUpperCase() && (!location || String(r[li] ?? '').trim().toUpperCase() === String(location).trim().toUpperCase()))
    }

    function inventoryAssignment(part) {
        const d = window.InventoryDB?.get?.();
        if (!d) return null;
        const p = d.headers.find(h => /numero.*parte|part.*number/i.test(h)),
            rack = d.headers.find(h => /^(localizaci[oó]n|localizacion|location)$/i.test(String(h).trim())),
            line = d.headers.find(h => /^(linea|line)$/i.test(String(h).trim()));
        if (!p) return null;
        const wanted = String(part ?? '').trim().toUpperCase(),
            records = d.records.filter(r => String(r[p] ?? '').trim().toUpperCase() === wanted),
            preferred = records.find(r => r.Database === 'Main') || records[0];
        return preferred ? {
            rack: rack ? String(preferred[rack] ?? '').trim() : '',
            production: line ? String(preferred[line] ?? '').trim() : '',
            database: preferred.Database || 'Main'
        } : null
    }

    function enrich(rec) {
        const d = wh(),
            r = findWarehouse(rec['Numero De Parte'], rec.Localizacion);
        if (r && d) {
            const x = idx(d);
            rec.Localizacion = rec.Localizacion || r[x.location] || '';
            rec.Serie = rec.Serie || r[x['lot/serial']] || '';
            rec.Referencia = rec.Referencia || r[x.reference] || ''
        }
        const assignment = inventoryAssignment(rec['Numero De Parte']);
        if (assignment) {
            rec.Rack = assignment.rack;
            rec.Produccion = assignment.production
        } else {
            rec.Rack = rec.Rack || '';
            rec.Produccion = rec.Produccion || ''
        }
        return rec
    }

    function recalc() {
        rows = rows.map(enrich);
        persist();
        renderRows()
    }

    function selectedPasteFields() {
        return [...document.querySelectorAll('#transferPasteFields input:checked')].map(x => x.value)
    }

    function updatePasteStatus() {
        const chosen = selectedPasteFields(),
            status = $('#transferPasteStatus');
        status.textContent = chosen.length ? `Expected columns: ${chosen.join(' → ')}` : 'Select at least one column before pasting.';
        status.className = `warehouse-paste-status ${chosen.length?'ready':'error'}`;
        $('#transferApplyPaste').disabled = !chosen.length
    }

    function setPasteFields(list) {
        const wanted = new Set(list);
        document.querySelectorAll('#transferPasteFields input').forEach(x => x.checked = wanted.has(x.value));
        updatePasteStatus()
    }

    function applyPaste() {
        const p = parse($('#transferRawPaste').value);
        if (!p.length) return alert('Paste at least one row.');
        const chosen = selectedPasteFields();
        if (!chosen.length) return alert('Select at least one pasted column.');
        const normalized = s => String(s ?? '').trim().toLowerCase().replace(/[^a-z0-9]/g, ''),
            first = p[0].map(normalized),
            known = new Map(fields.map(f => [normalized(f), f])),
            hasHeader = first.some(x => known.has(x)),
            data = hasHeader ? p.slice(1) : p,
            headerFields = hasHeader ? first.map(x => known.get(x) || null) : chosen;
        let added = 0,
            skipped = 0;
        data.forEach(values => {
            if (!values.some(v => String(v).trim())) return;
            const r = {};
            headerFields.forEach((field, i) => {
                if (field && chosen.includes(field)) r[field] = values[i] ?? ''
            });
            if (!hasHeader) chosen.forEach((field, i) => r[field] = values[i] ?? '');
            if (!String(r['Numero De Parte'] ?? '').trim() && chosen.includes('Numero De Parte')) {
                skipped++;
                return
            }
            const enriched = enrich(r),
                pasteControlledFields = new Set(['Localizacion', 'Serie', 'Referencia']);
            pasteControlledFields.forEach(field => {
                if (!chosen.includes(field)) enriched[field] = ''
            });
            const assignment = inventoryAssignment(enriched['Numero De Parte']);
            enriched.Rack = assignment?.rack || '';
            enriched.Produccion = assignment?.production || '';
            rows.push(enriched);
            added++
        });
        persist();
        renderRows();
        $('#transferPasteDialog').close();
        const toast = $('#toast');
        toast.textContent = `${added} row(s) added${skipped?` • ${skipped} skipped`:''}.`;
        toast.classList.add('show');
        setTimeout(() => toast.classList.remove('show'), 1800)
    }

    function fillLocations() {
        const d = whAll();
        if (!d) return;
        const x = idx(d),
            li = x.location;
        if (li === undefined) return;
        const locations = [...new Set(d.rows.map(r => r[li]).filter(Boolean))].sort();
        $('#transferRackLocations').innerHTML = locations.map(v => `<option value="${esc(v)}">`).join('');
        $('#transferRackLookupList').innerHTML = $('#transferRackLocations').innerHTML
    }

    function loadRack() {
        const loc = $('#transferRackLookup').value.trim(),
            d = whAll();
        if (!loc) return alert('Enter a location.');
        if (!d) return alert('Import the 3.6.24.20 CSV first.');
        const x = idx(d),
            li = x.location,
            pi = x['item number'] ?? x.item,
            si = x['lot/serial'],
            ri = x.reference,
            qi = x['qty on hand'];
        if (li === undefined || pi === undefined) return alert('The imported CSV must include Location and Item columns.');
        const matches = d.rows.filter(r => String(r[li] ?? '').trim().toUpperCase() === loc.toUpperCase());
        if (!matches.length) return alert(`No records were found for location ${loc}. You can enter any location that exists in the imported CSV.`);
        matches.forEach(r => rows.push(enrich({
            Localizacion: r[li] || '',
            'Numero De Parte': r[pi] || '',
            Serie: si === undefined ? '' : r[si] || '',
            Referencia: ri === undefined ? '' : r[ri] || '',
            Cantidad: qi === undefined ? '' : r[qi] || '',
            Rack: loc,
            Produccion: ''
        })));
        persist();
        renderRows();
        $('#transferLoadRackDialog').close()
    }
    async function copyOutput() {
        if (!output.length) return;
        const text = output.join('\r\n');
        try {
            await navigator.clipboard.writeText(text)
        } catch {
            const t = document.createElement('textarea');
            t.value = text;
            document.body.appendChild(t);
            t.select();
            document.execCommand('copy');
            t.remove()
        }
        const toast = $('#toast');
        toast.textContent = `${output.length} output lines copied.`;
        toast.classList.add('show');
        setTimeout(() => toast.classList.remove('show'), 1800)
    }

    function exportOutput() {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([output.join('\r\n')], {
            type: 'text/plain'
        }));
        a.download = `transfer-${mode().toLowerCase().replace(/\s+/g,'-')}.txt`;
        a.click()
    }
    $('#transferMode').onchange = () => {
        persist();
        renderActions()
    };
    ['transferNewLocation', 'transferLeatherLocation', 'transferSeriesValue', 'transferRackLocation'].forEach(id => $('#' + id).oninput = persist);
    $('#transferActions').onclick = e => {
        const b = e.target.closest('[data-transfer-action]');
        if (b && !b.disabled) generate(b.dataset.transferAction)
    };
    $('#transferAddBtn').onclick = () => {
        rows.push({});
        persist();
        renderRows()
    };
    $('#transferInputBody').oninput = e => {
        const x = e.target.closest('[data-f]');
        if (!x) return;
        const i = +x.closest('tr').dataset.i;
        rows[i][x.dataset.f] = x.value;
        if (x.dataset.f === 'Numero De Parte') {
            const assignment = inventoryAssignment(x.value);
            if (assignment) {
                rows[i].Rack = assignment.rack;
                rows[i].Produccion = assignment.production
            } else {
                rows[i].Rack = '';
                rows[i].Produccion = ''
            }
            persist();
            renderRows();
            const partInput = document.querySelector(`#transferInputBody tr[data-i="${i}"] [data-f="Numero De Parte"]`);
            partInput?.focus();
            partInput?.setSelectionRange(partInput.value.length, partInput.value.length);
            return
        }
        persist()
    };
    $('#transferInputBody').onclick = e => {
        if (e.target.dataset.del !== undefined) {
            rows.splice(+e.target.dataset.del, 1);
            persist();
            renderRows()
        }
    };
    $('#transferPasteBtn').onclick = () => {
        $('#transferRawPaste').value = '';
        updatePasteStatus();
        $('#transferPasteDialog').showModal()
    };
    document.querySelectorAll('.transfer-paste-close').forEach(b => b.onclick = () => $('#transferPasteDialog').close());
    document.querySelectorAll('#transferPasteFields input').forEach(x => x.onchange = updatePasteStatus);
    $('#transferPresetPartQty').onclick = () => setPasteFields(['Numero De Parte', 'Cantidad']);
    $('#transferPresetAll').onclick = () => setPasteFields(fields);
    $('#transferPresetNone').onclick = () => setPasteFields([]);
    $('#transferApplyPaste').onclick = applyPaste;
    $('#transferLoadRackBtn').onclick = () => {
        $('#transferRackLookup').value = $('#transferRackLocation').value;
        $('#transferLoadRackDialog').showModal()
    };
    document.querySelectorAll('.transfer-rack-close').forEach(b => b.onclick = () => $('#transferLoadRackDialog').close());
    $('#transferApplyRack').onclick = loadRack;
    $('#transferResetFormulasBtn').onclick = recalc;
    $('#transferClearInputBtn').onclick = () => {
        if (confirm(`Clear all ${rows.length} transfer input row(s) and every column?`)) {
            rows = [];
            persist();
            renderRows();
            const toast = $('#toast');
            toast.textContent = 'All transfer input rows and columns were cleared.';
            toast.classList.add('show');
            setTimeout(() => toast.classList.remove('show'), 1800)
        }
    };
    $('#transferClearOutput').onclick = () => {
        output = [];
        renderOutput()
    };
    $('#transferCopyOutput').onclick = copyOutput;
    $('#transferExportOutput').onclick = exportOutput;
    window.addEventListener('storage', e => {
        if (e.key === KEY) load();
        if (['inventory.master.v1', 'inventory.hilos.v1', 'inventory.piel.v1'].includes(e.key)) recalc()
    });
    window.addEventListener('inventory-db-updated', recalc);
    load()
})();


/* ===== safe Spanish shell labels ===== */
(() => {
    'use strict';
    const names = {
        rackView: 'Captura de Racks',
        inventoryReportView: 'Inventario',
        warehouseCsvView: '3.6.24.20',
        inventoryView: 'Base de Datos de Inventario',
        transferView: 'Transferencias'
    };
    document.addEventListener('click', e => {
        const b = e.target.closest('.tab-btn[data-view]');
        if (!b) return;
        const name = names[b.dataset.view];
        if (name) {
            const h = document.querySelector('header h1');
            if (h) h.textContent = name;
            document.title = `./Acu | ${name}`
        }
    }, true);
})();