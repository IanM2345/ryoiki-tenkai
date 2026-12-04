// Opening quick search (Ctrl + K) from anywhere: the sidebar and other buttons send this event and the
// QuickSearch component listens for it.
export const OPEN_QUICK_SEARCH = 'yw:quick-search';
export const openQuickSearch = () => window.dispatchEvent(new Event(OPEN_QUICK_SEARCH));
