// Unidades: 1 = lado de una casilla. azimuth 0 = detrás de blancas, 90 = lado de la columna h.
// captureSide: lado (x) donde se dejan las piezas comidas, el más lejano a la cámara.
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
}
