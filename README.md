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
