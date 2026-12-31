// The names, the Elo and the result, inside a form. onDetails gets only what changes.
export default function Details({ game, onDetails }) {
  const field = id => ({ id, value: game[id] ?? '', onChange: e => onDetails({ [id]: e.target.value }) })
  const elo = id => ({ ...field(id), onChange: e => onDetails({ [id]: e.target.value.replace(/\D/g, '') }), inputMode: 'numeric', maxLength: 4, autoComplete: 'off', placeholder: 'Elo' })
  return (
    <>
      <div className="player">
        <label>White <input {...field('white')} autoComplete="off" placeholder="Name (optional)" /></label>
        <input {...elo('whiteElo')} aria-label="Elo of White" />
      </div>
      <div className="player">
        <label>Black <input {...field('black')} autoComplete="off" placeholder="Name (optional)" /></label>
        <input {...elo('blackElo')} aria-label="Elo of Black" />
      </div>
      <label>Result
        <select {...field('result')}>
          <option value="*">Not set</option>
          <option value="1-0">White wins (1-0)</option>
          <option value="0-1">Black wins (0-1)</option>
          <option value="1/2-1/2">Draw (½-½)</option>
        </select>
      </label>
    </>
  )
}
