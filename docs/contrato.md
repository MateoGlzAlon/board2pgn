# Contrato común

La app del navegador y las pruebas de Node importan el mismo `src/detector.js`: JS puro, sin DOM.

```js
import { createDetector } from './detector.js'
const d = createDetector({ width, height, corners }) // corners: [[x,y] a8, h8, h1, a1], esquinas exteriores de las 64 casillas, en px del fotograma
const eventos = d.push(rgba, tMs)  // rgba: Uint8ClampedArray width*height*4; unas 5-10 veces por segundo
d.undo(); d.play(san)              // corregir a mano; play también resuelve una duda
d.fen(); d.pgn(); d.history()      // history: [{san, from, to, t}]
```

Eventos:
- `{type:'state', state:'moving'|'stable', t}`
- `{type:'move', san, from, to, fen, t}`
- `{type:'ambiguous', options:[san, ...], t}`: hay que preguntar
- `{type:'illegal', squares:['e4', ...], t}`: el tablero cambió y ninguna jugada legal lo explica

La partida empieza en la posición inicial y con la cámara fija. Coronación: dama por defecto.

## Archivos por vídeo
- Vídeo: `samples/<nombre>.<ext>`, ignorado por git. Ruta absoluta: `/Users/mateoglzalon/Documents/GitHub/digichess/samples`
- `test/fixtures/<nombre>.pgn`: respuesta correcta
- `test/fixtures/<nombre>.json`: `{ "video", "width", "height", "corners", "view":"vertical"|"diagonal", "synthetic":bool }`, con esquinas en px del vídeo original

## Correcciones y reanudación
- `play(san)` antes del primer `push`: reanuda. Los primeros fotogramas estables son la posición resultante, no la inicial.
- `play(san)` después: acepta la jugada y toma como referencia el siguiente tablero estable.
- `undo()`: la jugada deshecha no se vuelve a emitir mientras el tablero siga igual. Se rearma cuando el tablero cambia, por ejemplo al devolver la pieza. Una jugada distinta sí se puede emitir o elegir con `play`.
