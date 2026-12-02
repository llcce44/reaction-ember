(function () {
  try {
    if (window.top !== window) return;
    const m = location.hash.match(/[#&]rsync=([^&]+)/);
    if (m) sessionStorage.setItem('__re_rsync', m[1]);
  } catch (e) {}
})();
