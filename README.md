# Inventory Management App

## Transfer assignments from Inventory Database
For each Transfer row, Numero De Parte is matched case-insensitively against the combined Inventory Database. Main is preferred when the same part exists in multiple sub-tabs. Rack is filled from the matching record's Localización and Produccion is filled from Linea. Assignments update after typing or pasting a part number, loading warehouse rows, selecting Reset Rack/Production, or changing Main/Hilos/Piel. If no database match exists, both calculated assignment fields remain blank.


## Transfer paste field selection and full clear
The Paste transfer rows dialog now provides checkboxes for Localizacion, Numero De Parte, Serie, Referencia, Cantidad, Rack, and Produccion. Checked fields define the expected left-to-right pasted column order. Presets select Part + Qty, all columns, or no columns. Header rows are detected when present, and unchecked fields are ignored. Clear input now deletes every transfer row, clearing all seven columns rather than retaining Rack or Produccion values.


## Transfer paste checkbox enforcement
Unchecked paste fields now remain blank after import. Database and warehouse enrichment no longer fills Localizacion, Serie, Referencia, Rack, or Produccion unless the corresponding checkbox is selected. For example, the Part + Qty preset imports only Numero De Parte and Cantidad. Rack and Produccion can still be populated later using Reset Rack/Production.


## Transfer paste assignment correction
Paste checkboxes now control only the columns supplied by the pasted text. Localizacion, Serie, and Referencia remain blank when unchecked. Rack and Produccion are calculated assignment fields and are always populated from the matching Inventory Database record: Rack from Localización and Produccion from Linea.


## Transfer layout refinement
The full Transfer toolbar is now integrated into the blue Transfer Center hero, keeping the workflow selector and all input actions in one header. The Screen Guide and generated Transfer Output now occupy two side-by-side panes in the output card, with independent scrolling. On narrow screens the two panes stack vertically.

## Equal Transfer output panes
The Screen Guide and Transfer Output panes now share the available width equally. Both panes use the same 24-pixel row height, matching monospace font metrics, aligned header heights, and synchronized horizontal row guides for easier line-by-line comparison.

## Site-wide Transfer visual system
The Transfer tab's modern workbook design is now the shared visual system for every top-level and sub-tab area: deep-blue worksheet headers, blue card accents, gradient toolbars, consistent buttons and form controls, workbook-style tables, soft card shadows, semantic section accents, matching dialogs, unified hover states, coordinated dark mode, and blue scrollbars. Existing tab-specific colors and business logic remain intact where they communicate meaning.

## Workbook table-head styling and Transfer background fix
The Transfer workbook look is now applied specifically to table headings across Inventory Database, Inventory, Rack Entry, 3.6.24.20, and Transfer. All table heads use the same deep-blue gradient, white bold labels, dark separators, subtle inset highlight, and rounded outer corners. Main Inventory retains its gray Item, blue Warehouse, and orange Production group headers. The Transfer view now uses a blue-gray workbook canvas rather than a white page, with coordinated light and dark mode backgrounds.


## acusensan.github.io integration theme
The application shell was redesigned to match the public ./Acu tools portal: a compact ./Acu brand header, Centro de herramientas-style navigation, light neutral canvas, white tool cards, dark ink active tabs, blue primary actions, subtle borders/shadows, uppercase compact table headings, and Spanish operations-tool visual hierarchy. The ./Acu brand links back to https://acusensan.github.io for straightforward integration into the existing site. All inventory, rack, warehouse, and transfer functionality remains local and unchanged.


## Traducción segura al español
Esta compilación parte de la versión ./Acu funcional. Solo se tradujeron nodos de texto visibles, títulos y placeholders. No se modificaron selectores, IDs, atributos data-*, claves de localStorage, nombres de campos, expresiones regulares ni cadenas internas usadas por la lógica. `app.js` conserva el código funcional de la compilación base y usa un módulo aislado únicamente para actualizar el título visible de la página.

### Color-coded tabs, responsive layout, and expanded themes

The five main tabs now use distinct colors for faster recognition: purple for Captura de Racks, teal for Inventario, blue for Transferencias, amber for 3.6.24.20, and crimson for Base de Datos de Inventario. The header now includes six persistent themes: Claro, Oscuro, Océano, Bosque, Atardecer, and Alto contraste. Mobile layouts use horizontally scrollable primary tabs, compact headers, wrapping or stacked toolbars, single-column output panes, full-width dialogs, and tighter spacing at 900 px, 600 px, and 380 px breakpoints.

### OLED Black and themed table headers

The Oscuro option is now OLED Black, using true `#000000` page backgrounds and near-black surfaces to reduce emitted light on OLED displays. Existing saved `dark` selections migrate automatically to `oled`. All `.table-head` elements, including `.table-head.rack-compact-head`, now inherit the selected theme's accent colors, controls, borders, and contrast treatment.

### Full theme propagation

Theme colors now apply consistently to all table column headers, alternating table rows, row hover and selected states, standard buttons, primary actions, danger actions, and the themed `.table-head`/`.rack-compact-head` toolbars. Each theme has its own readable row, border, button, and hover palette; OLED Black keeps true-black rows and Alto contraste preserves white/yellow high-contrast controls.

### Theme contrast and OLED surface audit

A complete theme consistency pass now covers cards, dialogs, lookup results, report panels, editable cells, inputs, selects, text areas, muted text, section titles, highlighted rows, editing states, warning panels, and spreadsheet-style rack surfaces. OLED Black explicitly overrides legacy white and pale backgrounds with true-black or near-black surfaces and uses light foreground colors throughout. Form controls also declare the correct browser `color-scheme`, reducing native white controls in OLED and High Contrast modes.

### Definitive theme override layer

The theme fix now uses a final, high-specificity override layer rather than relying on lower-specificity general rules. OLED Black explicitly covers every major workspace, table, rack spreadsheet, Transfer input grid, inventory summary group, lookup card, dialog, native form control, regular/primary/danger button, heading, muted label, warning state, and highlighted state. This resolves legacy ID-based and `!important` white backgrounds that previously overrode the theme. Non-OLED themes also receive explicit text contrast guardrails for gradient headers, forms, tables, dialogs, and muted labels.

### Two-theme configuration

The theme selector now contains only Claro and OLED Black. Previously saved Océano, Bosque, Atardecer, or Alto contraste preferences automatically fall back to Claro, while the former `dark` value continues migrating to OLED Black. In Claro, all text inside `.table-head`, `.rack-compact-head`, `.warehouse-import-head`, and the Transfer workbook header is forced to white; inputs and light action buttons inside those headers retain dark text for readability.

### Transfer workbook hero themes

The Transferencias `.transfer-workbook-hero` now has explicit Claro and OLED Black styling. Claro uses the Transfer tab's blue gradient with white identity and toolbar text. OLED Black uses true black and near-black surfaces with a cyan accent border, light text, a dark toolbar, and dark process selector. These selectors include `#transferView` and `!important` so they override the original fixed hero and toolbar colors.
