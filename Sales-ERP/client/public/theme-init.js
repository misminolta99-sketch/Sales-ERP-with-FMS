// Applies the saved light/dark choice before the app loads (kept as a separate file
// because the server's security policy does not allow scripts written inside index.html).
try {
  var t = localStorage.getItem('mc-theme');
  if (t === 'dark' || (!t && window.matchMedia('(prefers-color-scheme: dark)').matches)) {
    document.documentElement.classList.add('dark');
  }
} catch {
  /* private mode — ignore */
}
