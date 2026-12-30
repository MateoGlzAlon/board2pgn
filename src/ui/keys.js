// A shortcut must not act while the person writes, uses a system shortcut or has a dialog open.
// With `press`, neither on a control that the key would press.
export const isBusy = (e, press) => e.altKey || e.metaKey || e.ctrlKey || !!document.querySelector('dialog[open]')
  || !!e.target.closest?.(press ? 'button, input, select, textarea, a, [role=button]' : 'input, select, textarea')
