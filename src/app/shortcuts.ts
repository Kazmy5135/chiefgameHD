export type Shortcuts = Readonly<Record<string, () => void>>;

/** 单键快捷键，键名用 KeyboardEvent.code。按住不放只算一次；带 Ctrl 的留给浏览器。 */
export function bindShortcuts(shortcuts: Shortcuts): void {
  window.addEventListener('keydown', (event) => {
    const run = shortcuts[event.code];
    if (!run || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    run();
  });
}
