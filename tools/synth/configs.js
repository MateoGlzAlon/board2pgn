// Unidades: 1 = lado de una casilla. azimuth 0 = detrás de blancas, 90 = lado de la columna h.
// captureSide: lado (x) donde se dejan las piezas comidas, el más lejano a la cámara.
// hard (opcional): dificultades de móvil real.
//   lens: distorsión de barril; shake: vibración en px; bump: [dx, dy] en px que se queda para siempre
//   nudge, hover, linger, feint: probabilidad por jugada de rozar una vecina, dudar antes, demorarse después o amagar
//   autoExposure: salto máximo de ganancia; person: sombra de alguien que pasa
export const configs = {
  synth_diag1: {
    seed: 11, view: 'diagonal', captureSide: 1,
    camera: { elevation: 55, azimuth: 5, distance: 15.5, fov: 34, target: [0.2, 0, 0.1] },
    board: { light: '#dcb98a', dark: '#6e4327', frame: '#4a2614', grain: 0.10 },
    pieces: { white: '#d9b57c', black: '#1d1714', roughness: 0.38 },
    table: '#8d8478',
    light: { key: [-7, 13, -5], color: '#ffe2bd', intensity: 2.6, ambient: 0.55, exposure: 0.95, softness: 5 },
    skin: '#b97f5f', sleeve: '#2f3b4c',
    noise: 7, crf: 25,
  },
  synth_diag2: {
    seed: 22, view: 'diagonal', captureSide: -1,
    camera: { elevation: 45, azimuth: 43, distance: 17, fov: 34, target: [0, 0, 0.2] },
    board: { light: '#e6e4d6', dark: '#2f6b46', frame: '#e4e2d8', grain: 0.03 },
    pieces: { white: '#e8dcc0', black: '#17181a', roughness: 0.3 },
    table: '#3a3330',
    light: { key: [9, 11, -4], color: '#e6efff', intensity: 2.2, ambient: 0.5, exposure: 0.68, softness: 9 },
    skin: '#7a4c35', sleeve: '#b9b4aa',
    noise: 9, crf: 27,
  },
  synth_diag3: {
    seed: 33, view: 'diagonal', captureSide: 1,
    camera: { elevation: 50, azimuth: -86, distance: 16.5, fov: 34, target: [0, 0, 0] },
    board: { light: '#c9b8a0', dark: '#7d4a3a', frame: '#2b2422', grain: 0.12 },
    pieces: { white: '#cfa668', black: '#4a2219', roughness: 0.45 },
    table: '#b9b3a6',
    light: { key: [4, 12, 8], color: '#fff0dc', intensity: 2.4, ambient: 0.6, exposure: 0.85, softness: 4 },
    skin: '#d3a083', sleeve: '#7b2f35',
    noise: 8, crf: 26,
  },
  synth_vert1: {
    seed: 44, view: 'vertical', captureSide: 1,
    camera: { elevation: 85, azimuth: 2, distance: 16.5, fov: 34, target: [0.3, 0, 0] },
    board: { light: '#e8cf9c', dark: '#4d3021', frame: '#5e2f1d', grain: 0.10 },
    pieces: { white: '#dcb478', black: '#1b1512', roughness: 0.35 },
    table: '#cfc8bd',
    light: { key: [-4, 12, 8], color: '#ffd9a6', intensity: 2.7, ambient: 0.5, exposure: 0.85, softness: 5 },
    skin: '#a56b4c', sleeve: '#3d4a3a',
    noise: 7, crf: 25,
  },
  synth_dura1: {
    seed: 58, view: 'diagonal', captureSide: -1,
    camera: { elevation: 50, azimuth: 27, distance: 18.5, fov: 34, target: [0, 0, 0.5] },
    board: { light: '#d8bb8c', dark: '#5b3a26', frame: '#3b2115', grain: 0.12 },
    pieces: { white: '#d3ab6d', black: '#241a15', roughness: 0.33 },
    table: '#77706a',
    light: { key: [8, 12, -3], color: '#ffe0b8', intensity: 2.5, ambient: 0.5, exposure: 0.85, softness: 6 },
    skin: '#c08a6a', sleeve: '#27272b',
    noise: 11, crf: 29,
    hard: { lens: 0.05, shake: 0.5, bump: [2.6, -1.7], nudge: 0.45, hover: 0.2, linger: 0.15, feint: 0.15, autoExposure: 0.18, person: true },
  },
  synth_dura2: {
    seed: 67, view: 'diagonal', captureSide: -1,
    camera: { elevation: 47, azimuth: 150, distance: 18.5, fov: 34, target: [0, 0, -0.5] },
    board: { light: '#dfd9c8', dark: '#5c6f86', frame: '#33393f', grain: 0.05 },
    pieces: { white: '#e0d2b0', black: '#2a1d18', roughness: 0.4 },
    table: '#9b8468',
    light: { key: [-6, 12, 7], color: '#f3f1ff', intensity: 2.3, ambient: 0.5, exposure: 0.6, softness: 8 },
    skin: '#8c5a40', sleeve: '#5d6b57',
    noise: 12, crf: 29,
    hard: { lens: 0.06, shake: 0.6, bump: [-1.9, 3.0], nudge: 0.45, hover: 0.2, linger: 0.15, feint: 0.15, autoExposure: 0.2, person: true },
  },
}
