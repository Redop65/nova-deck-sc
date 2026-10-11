// Visibility adapter around the existing, single DECK initialization.
// Hiding this view never starts/stops AFK, cancels commands or rebuilds buttons.
export function createDeckView({ root, editor, nav, body }) {
  let mounted = false;
  let editing = false;
  function render() {
    root.hidden = !mounted || editing;
    editor.hidden = !mounted || !editing;
    nav.hidden = !mounted;
    body.classList.toggle("editing", mounted && editing);
  }
  return {
    get editing() { return editing; },
    mount() { mounted = true; render(); },
    unmount() { mounted = false; render(); },
    setEditing(enabled) { editing = enabled; render(); },
  };
}
