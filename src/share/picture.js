// A drawing of the digital board as a PNG, with a title above and a line of text below.
const SIDE = 1080, EDGE = 60, TITLE = 96, TEXT = 84
const STYLES = ['fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'opacity', 'font-size', 'font-family', 'font-weight', 'text-anchor']

export async function boardPicture(svg, title, text) {
  const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d'), board = SIDE - 2 * EDGE
  canvas.width = SIDE
  canvas.height = TITLE + board + TEXT + EDGE / 2
  ctx.fillStyle = '#f3f5f0' // always light: it goes to other people
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(await drawn(svg, board), EDGE, TITLE, board, board)
  ctx.fillStyle = '#17251f'
  ctx.textBaseline = 'middle'
  write(ctx, title, 500, 40, TITLE / 2 + 4, board)
  write(ctx, text, 400, 32, TITLE + board + TEXT / 2 + 8, board)
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('no picture')), 'image/png'))
}

// Smaller letters for a long text, and cut if it still does not fit.
function write(ctx, text, weight, size, y, width) {
  const font = n => { ctx.font = `${weight} ${n}px Prompt, system-ui, sans-serif` }
  for (font(size); size > 24 && ctx.measureText(text).width > width; font(--size));
  let shown = text
  while (shown && ctx.measureText(shown).width > width) shown = [...shown.replace(/…$/, '')].slice(0, -1).join('') + '…'
  ctx.fillText(shown, EDGE, y)
}

// The styles of the page do not reach a picture, so each shape takes them along.
async function drawn(svg, size) {
  const copy = svg.cloneNode(true), from = svg.querySelectorAll('*')
  copy.querySelectorAll('*').forEach((el, i) => {
    const style = getComputedStyle(from[i])
    for (const name of STYLES) el.style.setProperty(name, style.getPropertyValue(name))
  })
  copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  copy.setAttribute('width', size)
  copy.setAttribute('height', size)
  const image = new Image()
  image.src = 'data:image/svg+xml,' + encodeURIComponent(new XMLSerializer().serializeToString(copy))
  await image.decode()
  return image
}
