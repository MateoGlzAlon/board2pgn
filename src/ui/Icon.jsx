// One stroke icon set, in a 24x24 box.
const PATHS = {
  back: 'M15 5l-7 7 7 7',
  camera: 'M4 8h3l2-3h6l2 3h3v11H4zM12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
  video: 'M4 5h16v14H4zM10 9l5 3-5 3z',
  pause: 'M8 5v14M16 5v14',
  play: 'M8 5l11 7-11 7z',
  fast: 'M4 6l7 6-7 6zM13 6l7 6-7 6z',
  corners: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  rotate: 'M20 12a8 8 0 1 1-2.5-5.8M20 3v5h-5',
  undo: 'M8 5L4 9l4 4M4 9h10a5 5 0 0 1 0 10h-4',
  edit: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',
  plus: 'M12 5v14M5 12h14',
  download: 'M12 4v11M7 10.5l5 5 5-5M5 20h14',
  up: 'M6 15l6-6 6 6',
  down: 'M6 9l6 6 6-6',
  first: 'M17 5l-7 7 7 7M6 5v14',
  next: 'M9 5l7 7-7 7',
  last: 'M7 5l7 7-7 7M18 5v14',
}

export default function Icon({ name }) {
  return <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={PATHS[name]} /></svg>
}
