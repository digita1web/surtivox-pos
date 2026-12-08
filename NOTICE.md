# Avisos y atribuciones

## Surtivox POS

Surtivox POS es un producto propietario creado por Mateo Castro. El código base inicial fue heredado de OpenPocket POS (licencia MIT), cuyo aviso legal original se conserva en LICENSES/MIT_LICENSE.txt. Todo el código nuevo, las modificaciones, la arquitectura en la nube (Workers, D1) y el diseño de Surtivox POS son propiedad exclusiva de Mateo Castro.

## Open Food Facts

La app puede consultar nombres, marcas e imágenes de productos en Open Food Facts. Los datos de Open Food Facts están disponibles bajo la Open Database License (ODbL) 1.0.

- Sitio: https://world.openfoodfacts.org
- Licencia: https://opendatacommons.org/licenses/odbl/1-0/

Las imágenes y marcas de productos pertenecen a sus respectivos titulares. Surtivox POS no modifica los precios, el inventario ni las ventas a partir de esos datos externos.

## Impresión de recibos (ESC/POS)

Los comandos de impresión de los recibos para impresoras térmicas los genera la librería `@point-of-sale/receipt-printer-encoder`, creada por Niels Leenheer y publicada bajo la licencia MIT. Usa a su vez `@point-of-sale/codepage-encoder`, `canvas-dither` y `canvas-flatten` (del mismo autor, también MIT), y `@canvas/image-data` y `resize-image-data`, que declaran la licencia MIT en sus metadatos.

- Proyecto: https://github.com/NielsLeenheer/ReceiptPrinterEncoder
- Los avisos de copyright y el texto de la licencia están en LICENSES/THIRD_PARTY_MIT.txt.

Surtivox POS no modifica estas librerías.
