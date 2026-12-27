# Manual de digichess

> **BORRADOR.** Escrito leyendo la interfaz de la app y ensayándola con un detector de mentira.
> **PENDIENTE** marca lo que falta comprobar en la app final, con el detector real.

digichess mira un tablero real con una cámara fija y apunta la partida en un tablero digital y en un archivo PGN.

## 1. Arrancar

1. Instala [Node.js](https://nodejs.org) y abre una terminal en la carpeta del proyecto.
2. Ejecuta `npm install`.
3. Ejecuta `npm run dev`.
4. Abre `http://localhost:5173` en Chrome o Safari. **PENDIENTE: Safari.**

**Para usar la cámara del móvil** (**PENDIENTE**: todo este bloque):

1. Conecta el móvil y el ordenador a la misma wifi.
2. Ejecuta `npm run movil`.
3. Abre en el móvil la dirección `https://…:4173` que sale en la terminal.
4. Acepta el aviso de certificado del navegador.

## 2. Colocar la cámara

1. Pon las piezas en la posición inicial.
2. Apoya la cámara donde se vean las 64 casillas, desde arriba o en diagonal.
3. No la muevas durante la partida.

**PENDIENTE:** ángulos que funcionan bien, según `docs/resultados.md`.

## 3. Elegir cámara o vídeo

- **Usar la cámara:** da permiso cuando el navegador lo pida. **PENDIENTE.**
- **Abrir un vídeo:** elige un archivo que empiece con la posición inicial.

El vídeo se analiza en tu dispositivo y no se envía a ningún sitio.

## 4. Marcar las esquinas

1. Toca las esquinas exteriores de las 64 casillas, sin contar el marco, en este orden: **a8, h8, h1, a1**.
2. Comprueba que la rejilla cae sobre las casillas y que las blancas están en las filas 1 y 2.
3. Si no encaja, arrastra las esquinas. **PENDIENTE.**
4. Pulsa **Empezar**.

## 5. Jugar

1. Haz la jugada y aparta la mano.
2. Mira el estado: «Mano encima del tablero» mientras mueves, «Listo» cuando el tablero está quieto.
3. La jugada aparece en el tablero digital y en la lista.

Con un vídeo, el análisis va casi a la velocidad real. No ocultes la pestaña: se pausa.

La app usa las letras españolas: R rey, D dama, T torre, A alfil, C caballo.

## 6. Si algo sale mal

| Qué ves | Qué haces |
| --- | --- |
| «¿Qué jugada se ha hecho?» | Pulsa la jugada correcta. Un vídeo espera tu respuesta. |
| «Ninguna jugada legal explica el cambio…» | Corrige el tablero o elige la jugada. **PENDIENTE.** |
| Una jugada equivocada | **Pausa** → **Deshacer la última** → elige la buena en «Jugada a mano…» → **Añadir** → **Seguir**. |
| La cámara se ha movido | Pulsa **Recalibrar** y marca las esquinas otra vez. Con un vídeo, el análisis empieza de cero. **PENDIENTE.** |

## 7. Guardar y revivir la partida

1. Usa **Anterior**, **Siguiente** o toca una jugada de la lista para recorrer la partida.
2. Escribe los nombres y el resultado si quieres.
3. Pulsa **Descargar PGN**. El archivo se abre en cualquier programa de ajedrez.

La partida se guarda sola en el navegador. Para volver a ella, pulsa **Ver partida** en Inicio. **PENDIENTE.**

## Límites

- La partida tiene que empezar en la posición inicial.
- **PENDIENTE:** coronación a una pieza que no sea dama.
- **PENDIENTE:** aciertos y fallos medidos; se copiarán de `docs/resultados.md`.
