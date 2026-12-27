# digichess

Graba un tablero real con la cámara y obtén un tablero digital en vivo y un PGN. El vídeo no sale del dispositivo.

## Arrancar

```sh
npm install
npm run dev      # en este ordenador: http://localhost:5173
npm run movil    # para el móvil, en la misma wifi
```

Con `npm run movil`, abre en el móvil la dirección `https://192.168…:4173` que sale como «Network». El certificado es propio, así que el navegador avisa la primera vez: elige continuar (en iPhone, «Mostrar detalles» y «visitar este sitio web»). Sin HTTPS el móvil no deja usar la cámara.

## Usar

1. Elige la cámara o un vídeo que empiece en la posición inicial.
2. Toca las esquinas exteriores del tablero en orden a8, h8, h1, a1 y ajusta la rejilla.
3. Juega. Si hay una duda, elige la jugada. Al acabar, descarga el PGN.

## Desarrollo

- `npm test`: pruebas de Node.
- `npm run test:app [carpeta]`: recorre la app en Chromium y guarda capturas (necesita ffmpeg).
- `npm run dev:doble`: la app con un detector de mentira que sigue un guion.
- `?corners=x,y,x,y,x,y,x,y`: esquinas a8, h8, h1, a1 en px del vídeo; salta la calibración.

Las piezas de `src/board.js` están dibujadas para este proyecto.
