import Icon from './Icon.jsx'

export const TileText = ({ icon, title, text }) => <><Icon name={icon} /><span><strong>{title}</strong><small>{text}</small></span></>

// A big button that says what it does.
export default function Tile({ icon, title, text, className = '', ...rest }) {
  return <button className={`tile ${className}`} {...rest}><TileText icon={icon} title={title} text={text} /></button>
}
